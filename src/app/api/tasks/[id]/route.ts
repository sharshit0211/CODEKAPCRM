import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth/server-auth';
import {
  canAccessDepartment,
  canAccessTask,
  forbiddenResponse,
  isDepartmentAdmin,
  isSuperAdmin,
} from '@/lib/auth/rbac';
import { TaskStatus } from '@/lib/types';

async function resolveTaskProjectDepartment(projectId?: string | null): Promise<string | null> {
  if (!projectId) return null;
  try {
    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: { department: true },
    });
    return project?.department || null;
  } catch {
    return null;
  }
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireAuth(req);
    if (auth.response) return auth.response;
    const currentUser = auth.user;

    const { id } = await params;
    const body = await req.json();
    const { status, title, description, priority, dueDate } = body;

    const existingTask = await prisma.task.findUnique({
      where: { id },
    });

    if (!existingTask) {
      return NextResponse.json({ error: 'Task not found.' }, { status: 404 });
    }

    const projectDept = await resolveTaskProjectDepartment(existingTask.projectId);
    if (!canAccessTask(currentUser, existingTask, projectDept, 'write')) {
      return forbiddenResponse('Forbidden: You do not have permission to edit this task.');
    }

    const updateData: any = {};
    if (status) updateData.status = status as TaskStatus;
    if (title) updateData.title = String(title).trim();
    if (description !== undefined) updateData.description = String(description).trim();
    if (priority) updateData.priority = priority;
    if (dueDate !== undefined) updateData.dueDate = dueDate;

    const updatedTask = await prisma.task.update({
      where: { id },
      data: updateData,
    });

    if (status && status !== existingTask.status) {
      await prisma.auditLog.create({
        data: {
          userId: currentUser.uid,
          userName: currentUser.name,
          action: `Task Status Updated to [${status}]: ${updatedTask.title}`,
          status: 'SUCCESS',
          details: `Updated by ${currentUser.name} (${currentUser.email})`,
        },
      });
    }

    return NextResponse.json({ success: true, task: updatedTask });
  } catch (error: any) {
    console.error('[Task PATCH Error]:', error);
    return NextResponse.json({ error: 'Failed to update task.' }, { status: 500 });
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireAuth(req);
    if (auth.response) return auth.response;
    const currentUser = auth.user;

    const { id } = await params;
    const existingTask = await prisma.task.findUnique({
      where: { id },
    });

    if (!existingTask) {
      return NextResponse.json({ error: 'Task not found.' }, { status: 404 });
    }

    const projectDept = await resolveTaskProjectDepartment(existingTask.projectId);
    const canDelete =
      isSuperAdmin(currentUser) ||
      existingTask.assignedById === currentUser.uid ||
      (isDepartmentAdmin(currentUser) && projectDept !== null && canAccessDepartment(currentUser, projectDept));

    if (!canDelete) {
      return forbiddenResponse('Forbidden: You do not have permission to delete this task.');
    }

    await prisma.task.delete({
      where: { id },
    });

    return NextResponse.json({ success: true, message: 'Task deleted successfully.' });
  } catch (error: any) {
    console.error('[Task DELETE Error]:', error);
    return NextResponse.json({ error: 'Failed to delete task.' }, { status: 500 });
  }
}
