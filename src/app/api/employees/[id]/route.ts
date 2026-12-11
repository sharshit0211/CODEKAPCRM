import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ensureSeedData } from '@/lib/seed';
import { requireAuth } from '@/lib/auth/server-auth';
import {
  canAccessDepartment,
  canManageEmployees,
  forbiddenResponse,
  isDepartmentAdmin,
  isSuperAdmin,
  requirePermission,
} from '@/lib/auth/rbac';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth(req);
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();
    const { id } = await params;
    const employee = await prisma.employee.findFirst({
      where: {
        OR: [{ id }, { employeeId: id }],
      },
    });

    if (!employee) {
      return NextResponse.json({ error: 'Employee not found.' }, { status: 404 });
    }

    const canView =
      isSuperAdmin(auth.user) ||
      employee.email.toLowerCase() === auth.user.email.toLowerCase() ||
      (isDepartmentAdmin(auth.user) && canAccessDepartment(auth.user, employee.department));

    if (!canView) {
      return forbiddenResponse('Forbidden: You do not have permission to view this employee record.');
    }

    return NextResponse.json(employee);
  } catch (error: any) {
    console.error('[Employee GET Error]:', error);
    return NextResponse.json({ error: 'Failed to load employee.' }, { status: 500 });
  }
}

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth(req);
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();
    const { id } = await params;
    const body = await req.json();
    const { name, email, phone, department, designation, role, status, workloadScore, avatar, managerName } = body;

    const existing = await prisma.employee.findFirst({
      where: {
        OR: [{ id }, { employeeId: id }],
      },
    });

    if (!existing) {
      return NextResponse.json({ error: 'Employee not found.' }, { status: 404 });
    }

    if (!canManageEmployees(auth.user, existing.department)) {
      return forbiddenResponse('Forbidden: You do not have permission to update this employee.');
    }

    if (!isSuperAdmin(auth.user)) {
      if (department && !canAccessDepartment(auth.user, department)) {
        return forbiddenResponse('Forbidden: Cannot transfer employee to another department.');
      }
      if (role && String(role).toUpperCase() === 'SUPER_ADMIN') {
        return forbiddenResponse('Forbidden: Only Super Admin can assign SUPER_ADMIN role.');
      }
    }

    const updated = await prisma.employee.update({
      where: { id: existing.id },
      data: {
        ...(name ? { name: String(name).trim() } : {}),
        ...(email ? { email: String(email).toLowerCase().trim() } : {}),
        phone: phone !== undefined ? (phone ? String(phone).trim() : null) : undefined,
        ...(department ? { department: String(department).trim() } : {}),
        ...(designation ? { designation: String(designation).trim() } : {}),
        ...(role ? { role: String(role).toUpperCase() } : {}),
        ...(status ? { status: String(status).toUpperCase() } : {}),
        ...(workloadScore !== undefined ? { workloadScore: Number(workloadScore) } : {}),
        ...(avatar !== undefined ? { avatar: avatar || null } : {}),
        ...(managerName !== undefined ? { managerName: managerName ? String(managerName).trim() : null } : {}),
      },
    });

    try {
      if (updated.email) {
        await prisma.user.updateMany({
          where: { email: updated.email },
          data: {
            name: updated.name,
            title: updated.designation,
            department: updated.department,
            ...(updated.avatar ? { avatar: updated.avatar } : {}),
          },
        });
      }
    } catch {}

    return NextResponse.json(updated);
  } catch (error: any) {
    console.error('[Employee PUT Error]:', error);
    return NextResponse.json({ error: 'Failed to update employee.' }, { status: 500 });
  }
}

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  return PUT(req, context);
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission(
    req,
    isSuperAdmin,
    'Forbidden: Only Super Admin can delete employee records.'
  );
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();
    const { id } = await params;

    const existing = await prisma.employee.findFirst({
      where: {
        OR: [{ id }, { employeeId: id }],
      },
    });

    if (!existing) {
      return NextResponse.json({ error: 'Employee not found.' }, { status: 404 });
    }

    await prisma.employee.delete({
      where: { id: existing.id },
    });

    return NextResponse.json({ success: true, message: 'Employee removed.' });
  } catch (error: any) {
    console.error('[Employee DELETE Error]:', error);
    return NextResponse.json({ error: 'Failed to delete employee.' }, { status: 500 });
  }
}
