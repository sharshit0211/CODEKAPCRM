import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth/server-auth';
import {
  canAccessDepartment,
  forbiddenResponse,
  isDepartmentAdmin,
  isSuperAdmin,
} from '@/lib/auth/rbac';
import { TaskPriority } from '@/lib/types';
import { ensureSeedData } from '@/lib/seed';
import { createTaskInFirestore } from '@/lib/firebase/firestore-service';
import nodemailer from 'nodemailer';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request) {
  try {
    await ensureSeedData();

    const auth = await requireAuth(req);
    if (auth.response) return auth.response;
    const currentUser = auth.user;

    const { searchParams } = new URL(req.url);
    const filterUser = searchParams.get('userId');
    const filterEmail = searchParams.get('email');
    const filterStatus = searchParams.get('status');
    const all = searchParams.get('all') === 'true';

    const whereClause: any = {};

    if (isSuperAdmin(currentUser)) {
      if (!all && (filterUser || filterEmail)) {
        const orConditions: any[] = [];
        if (filterUser) orConditions.push({ assignedToId: filterUser });
        if (filterEmail) orConditions.push({ assignedToEmail: filterEmail.toLowerCase().trim() });
        whereClause.OR = orConditions;
      }
    } else if (isDepartmentAdmin(currentUser)) {
      // Department Admin sees tasks assigned to them or created by them or belonging to their department's users
      const deptUsers = await prisma.user.findMany({
        select: { id: true, email: true, department: true },
      });
      const deptEmails = deptUsers
        .filter((u) => canAccessDepartment(currentUser, u.department))
        .map((u) => u.email.toLowerCase());
      const deptIds = deptUsers
        .filter((u) => canAccessDepartment(currentUser, u.department))
        .map((u) => u.id);

      whereClause.OR = [
        { assignedToId: { in: deptIds } },
        { assignedToEmail: { in: deptEmails } },
        { assignedById: currentUser.uid },
      ];
    } else {
      // Regular department member sees ONLY their own assigned or created tasks
      const myEmail = currentUser.email.toLowerCase().trim();
      whereClause.OR = [
        { assignedToId: currentUser.uid },
        { assignedToEmail: myEmail },
        { assignedById: currentUser.uid },
      ];
    }

    if (filterStatus && filterStatus !== 'ALL') {
      whereClause.status = filterStatus;
    }

    const tasks = await prisma.task.findMany({
      where: whereClause,
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json(tasks);
  } catch (error: any) {
    console.error('[Tasks GET Error]:', error);
    return NextResponse.json({ error: 'Failed to retrieve tasks.' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    await ensureSeedData();

    const auth = await requireAuth(req);
    if (auth.response) return auth.response;
    const currentUser = auth.user;

    if (currentUser.role === 'VIEWER') {
      return forbiddenResponse('Forbidden: Viewers cannot create tasks.');
    }

    const body = await req.json().catch(() => ({}));
    const {
      title,
      description,
      priority = 'MEDIUM',
      assignedToId,
      assignedToName,
      assignedToEmail,
      clientId,
      clientName,
      campaignId,
      campaignName,
      dueDate,
    } = body;

    if (!title || !title.trim()) {
      return NextResponse.json({ error: 'Task title is required.' }, { status: 400 });
    }

    if (!assignedToEmail || !assignedToEmail.trim()) {
      return NextResponse.json({ error: 'Please select a team member or enter an assignee email.' }, { status: 400 });
    }

    const cleanEmail = assignedToEmail.toLowerCase().trim();

    // Non-Super Admin cannot assign tasks to users outside their own department
    if (!isSuperAdmin(currentUser) && cleanEmail !== currentUser.email.toLowerCase().trim()) {
      if (!isDepartmentAdmin(currentUser)) {
        return forbiddenResponse('Forbidden: Only Super Admin or Department Admin can assign tasks to other team members.');
      }
      const targetUser = await prisma.user.findFirst({ where: { email: cleanEmail } });
      if (targetUser && !canAccessDepartment(currentUser, targetUser.department)) {
        return forbiddenResponse('Forbidden: Cannot assign tasks to members of another department.');
      }
    }

    const cleanTitle = title.trim();
    const cleanDescription = (description || '').trim();
    const assignedById = currentUser.uid;
    const assignedByName = currentUser.name;
    const resolvedName = assignedToName || cleanEmail.split('@')[0];

    // 1. Create in Prisma DB
    const newTask = await prisma.task.create({
      data: {
        title: cleanTitle,
        description: cleanDescription,
        priority: (priority as TaskPriority) || 'MEDIUM',
        status: 'TODO',
        assignedToId: assignedToId || cleanEmail,
        assignedToName: resolvedName,
        assignedToEmail: cleanEmail,
        assignedById,
        assignedByName,
        clientId: clientId || null,
        clientName: clientName || null,
        campaignId: campaignId || null,
        campaignName: campaignName || null,
        dueDate: dueDate || null,
      },
    });

    // 2. Dual-write to Firestore asynchronously
    try {
      await createTaskInFirestore({
        id: newTask.id,
        title: newTask.title,
        description: newTask.description,
        priority: newTask.priority,
        status: newTask.status,
        assignedToId: newTask.assignedToId,
        assignedToName: newTask.assignedToName,
        assignedToEmail: newTask.assignedToEmail,
        assignedById: newTask.assignedById,
        assignedByName: newTask.assignedByName,
        clientId: newTask.clientId,
        clientName: newTask.clientName,
        dueDate: newTask.dueDate,
        createdAt: newTask.createdAt.toISOString(),
        updatedAt: newTask.updatedAt.toISOString(),
      });
    } catch (fsErr) {
      console.warn('[Firestore Task Sync notice]:', fsErr);
    }

    // 3. Record audit log safely
    try {
      await prisma.auditLog.create({
        data: {
          userId: assignedById,
          userName: assignedByName,
          action: `Assigned Task to ${newTask.assignedToName}: ${newTask.title}`,
          status: 'SUCCESS',
          details: `Priority: ${newTask.priority}, Due: ${newTask.dueDate || 'No deadline'}, Client: ${newTask.clientName || 'General'}`,
        },
      });
    } catch (auditErr) {
      console.warn('[Task Audit Log notice]:', auditErr);
    }

    // 4. Send email notification safely in background
    if (process.env.SMTP_USER && process.env.SMTP_PASS) {
      try {
        const isGmail = (process.env.SMTP_HOST || '').includes('gmail') || (process.env.SMTP_USER || '').includes('gmail');
        const transporter = nodemailer.createTransport(
          isGmail
            ? { service: 'gmail', auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } }
            : {
                host: process.env.SMTP_HOST || 'smtp.gmail.com',
                port: Number(process.env.SMTP_PORT) || 587,
                secure: process.env.SMTP_SECURE === 'true',
                auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
              }
        );

        const appUrl = req.headers.get('origin') || 'https://kairo-ai-agent.vercel.app';

        transporter.sendMail({
          from: process.env.EMAIL_FROM || process.env.SMTP_USER,
          to: newTask.assignedToEmail,
          subject: `🎯 New Task Assigned: ${newTask.title} [Priority: ${newTask.priority}]`,
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; padding: 20px; border: 1px solid #e2e8f0; border-radius: 14px; background: #ffffff;">
              <h2 style="color: #2563eb; margin-top: 0;">New Task Assigned by ${newTask.assignedByName}</h2>
              <div style="background: #f8fafc; padding: 16px; border-radius: 10px; margin: 16px 0; border: 1px solid #e2e8f0;">
                <h3 style="margin-top: 0; color: #0f172a;">${newTask.title}</h3>
                <p style="color: #475569; font-size: 14px; line-height: 1.5;">${newTask.description || 'No additional instructions provided.'}</p>
                <div style="margin-top: 12px; font-size: 13px; color: #334155;">
                  <p style="margin: 4px 0;"><strong>Priority:</strong> <span style="background: #fee2e2; color: #991b1b; padding: 2px 8px; border-radius: 4px; font-weight: bold;">${newTask.priority}</span></p>
                  ${newTask.dueDate ? `<p style="margin: 4px 0;"><strong>Due Date:</strong> ${newTask.dueDate}</p>` : ''}
                  ${newTask.clientName ? `<p style="margin: 4px 0;"><strong>Client / Business:</strong> ${newTask.clientName}</p>` : ''}
                </div>
              </div>
              <div style="text-align: center; margin-top: 24px;">
                <a href="${appUrl}/dashboard" style="background: #2563eb; color: #ffffff; padding: 12px 28px; border-radius: 8px; text-decoration: none; font-weight: bold; display: inline-block;">
                  View Task on Dashboard
                </a>
              </div>
            </div>
          `,
        }).catch((e) => console.warn('[Background Task Email Warning]:', e?.message));
      } catch (emailErr) {
        console.warn('[Task Email Notification Error]:', emailErr);
      }
    }

    return NextResponse.json({ success: true, task: newTask });
  } catch (error: any) {
    console.error('[Tasks POST Error]:', error);
    return NextResponse.json({ error: error.message || 'Unable to save task. Please try again.' }, { status: 500 });
  }
}
