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

export async function GET(req: Request) {
  const auth = await requireAuth(req);
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();
    const employees = await prisma.employee.findMany({
      orderBy: { createdAt: 'desc' },
    });

    if (isSuperAdmin(auth.user)) {
      return NextResponse.json(employees);
    }

    if (isDepartmentAdmin(auth.user)) {
      return NextResponse.json(
        employees.filter((e) => canAccessDepartment(auth.user, e.department))
      );
    }

    // Regular members see only their own employee record or active peers in their own department
    return NextResponse.json(
      employees.filter(
        (e) =>
          e.email.toLowerCase() === auth.user.email.toLowerCase() ||
          canAccessDepartment(auth.user, e.department)
      )
    );
  } catch (error: any) {
    console.error('[Employees GET Error]:', error);
    return NextResponse.json({ error: 'Failed to load employees.' }, { status: 500 });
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
      email,
      phone,
      department = 'Development',
      designation,
      role = 'EMPLOYEE',
      managerName,
    } = body;

    if (!canManageEmployees(auth.user, department)) {
      return forbiddenResponse('Forbidden: Only Super Admin or the Department Admin can add employees here.');
    }

    if (!isSuperAdmin(auth.user) && String(role).toUpperCase() === 'SUPER_ADMIN') {
      return forbiddenResponse('Forbidden: Only Super Admin can assign SUPER_ADMIN role.');
    }

    if (!name || !email) {
      return NextResponse.json({ error: 'Name and email are required.' }, { status: 400 });
    }

    const employeeCount = await prisma.employee.count();
    const employeeId = `CK-EMP-${String(employeeCount + 1).padStart(3, '0')}`;

    const newEmp = await prisma.employee.create({
      data: {
        employeeId,
        name: String(name).trim(),
        email: String(email).toLowerCase().trim(),
        phone: phone ? String(phone).trim() : null,
        department: String(department).trim(),
        designation: designation ? String(designation).trim() : 'Software Engineer',
        role: String(role).toUpperCase(),
        managerName: managerName ? String(managerName).trim() : auth.user.name,
        joiningDate: new Date().toISOString().split('T')[0],
        status: 'ACTIVE',
        avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(email)}`,
        workloadScore: 20,
      },
    });

    return NextResponse.json(newEmp, { status: 201 });
  } catch (error: any) {
    console.error('[Employees POST Error]:', error);
    return NextResponse.json({ error: 'Failed to create employee.' }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const auth = await requireAuth(req);
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();
    const body = await req.json();
    const {
      id,
      employeeId,
      name,
      email,
      phone,
      department,
      designation,
      role,
      status,
      workloadScore,
      avatar,
      managerName,
    } = body;

    const targetId = id || employeeId;
    if (!targetId) {
      return NextResponse.json({ error: 'Employee ID is required for update.' }, { status: 400 });
    }

    const existing = await prisma.employee.findFirst({
      where: {
        OR: [
          { id: targetId },
          { employeeId: targetId },
          ...(email ? [{ email: String(email).toLowerCase().trim() }] : []),
        ],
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
    console.error('[Employees PUT Error]:', error);
    return NextResponse.json({ error: 'Failed to update employee.' }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  return PUT(req);
}

export async function DELETE(req: Request) {
  const auth = await requirePermission(
    req,
    isSuperAdmin,
    'Forbidden: Only Super Admin can delete employees.'
  );
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();
    const url = new URL(req.url);
    let targetId = url.searchParams.get('id') || url.searchParams.get('employeeId');

    if (!targetId) {
      try {
        const body = await req.json();
        targetId = body.id || body.employeeId;
      } catch {}
    }

    if (!targetId) {
      return NextResponse.json({ error: 'Employee ID is required for deletion.' }, { status: 400 });
    }

    const existing = await prisma.employee.findFirst({
      where: {
        OR: [{ id: targetId }, { employeeId: targetId }],
      },
    });

    if (!existing) {
      return NextResponse.json({ error: 'Employee not found.' }, { status: 404 });
    }

    await prisma.employee.delete({
      where: { id: existing.id },
    });

    return NextResponse.json({ success: true, message: 'Employee permanently removed.' });
  } catch (error: any) {
    console.error('[Employees DELETE Error]:', error);
    return NextResponse.json({ error: 'Failed to delete employee.' }, { status: 500 });
  }
}
