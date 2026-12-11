import { NextResponse } from 'next/server';
import { UserProfile } from '../types';
import { requireAuth } from './server-auth';

/**
 * Canonicalizes department names for consistent comparison across User, Employee, Project, and Department records.
 */
export function normalizeDepartment(dept?: string | null): string {
  const d = (dept || '').toLowerCase().trim();
  if (!d) return '';
  if (d.includes('admin') || d.includes('manage') || d.includes('exec') || d.includes('ceo')) {
    return 'MANAGEMENT';
  }
  if (d.includes('finance') || d.includes('account') || d.includes('billing')) {
    return 'FINANCE';
  }
  if (d.includes('dev') || d.includes('tech') || d.includes('eng') || d.includes('software')) {
    return 'DEVELOPMENT';
  }
  if (d.includes('market') || d.includes('social') || d.includes('content') || d.includes('creative')) {
    return 'MARKETING';
  }
  if (d.includes('sale') || d.includes('crm') || d.includes('lead') || d.includes('biz') || d.includes('business')) {
    return 'SALES';
  }
  return d.toUpperCase();
}

export function isSuperAdmin(user: UserProfile): boolean {
  return user.role === 'ADMIN';
}

export function isDepartmentAdmin(user: UserProfile): boolean {
  return user.role === 'MANAGER';
}

export function isFinanceUser(user: UserProfile): boolean {
  if (isSuperAdmin(user)) return true;
  if (normalizeDepartment(user.department) === 'FINANCE') return true;
  const title = (user.title || '').toLowerCase();
  return title.includes('finance') || title.includes('accountant') || title.includes('cfo');
}

export function canAccessDepartment(user: UserProfile, targetDepartment?: string | null): boolean {
  if (isSuperAdmin(user)) return true;
  const target = normalizeDepartment(targetDepartment);
  const mine = normalizeDepartment(user.department);
  if (!target || !mine) return false;
  return target === mine;
}

export function canManageEmployees(user: UserProfile, targetDepartment?: string | null): boolean {
  if (isSuperAdmin(user)) return true;
  if (isDepartmentAdmin(user) && targetDepartment) {
    return canAccessDepartment(user, targetDepartment);
  }
  return false;
}

export function canAccessFinance(user: UserProfile, mode: 'read' | 'write' = 'read'): boolean {
  if (isSuperAdmin(user)) return true;
  if (!isFinanceUser(user)) return false;
  if (mode === 'write' && user.role === 'VIEWER') return false;
  return true;
}

export function canAccessProject(
  user: UserProfile,
  project: {
    department?: string | null;
    managerId?: string | null;
    teamMembersJson?: string | null;
  },
  mode: 'read' | 'write' = 'read'
): boolean {
  if (isSuperAdmin(user)) return true;

  if (project.managerId && project.managerId === user.uid) {
    return mode === 'read' || user.role !== 'VIEWER';
  }

  if (mode === 'read' && isFinanceUser(user)) {
    return true;
  }

  if (mode === 'read' && project.teamMembersJson) {
    try {
      const members = JSON.parse(project.teamMembersJson);
      if (
        Array.isArray(members) &&
        members.some(
          (m: any) =>
            m === user.uid ||
            m === user.email ||
            m?.id === user.uid ||
            m?.email?.toLowerCase() === user.email.toLowerCase()
        )
      ) {
        return true;
      }
    } catch {}
  }

  if (canAccessDepartment(user, project.department)) {
    if (mode === 'read') return true;
    return isDepartmentAdmin(user);
  }

  return false;
}

export function canAccessTask(
  user: UserProfile,
  task: {
    assignedToId?: string | null;
    assignedToEmail?: string | null;
    assignedById?: string | null;
  },
  projectDepartment?: string | null,
  mode: 'read' | 'write' = 'read'
): boolean {
  if (isSuperAdmin(user)) return true;

  const isAssignee =
    (task.assignedToId && task.assignedToId === user.uid) ||
    (task.assignedToEmail && task.assignedToEmail.toLowerCase() === user.email.toLowerCase());
  const isCreator = task.assignedById && task.assignedById === user.uid;

  if (isAssignee || isCreator) {
    return mode === 'read' || user.role !== 'VIEWER';
  }

  if (projectDepartment && canAccessDepartment(user, projectDepartment)) {
    if (mode === 'read') return true;
    return isDepartmentAdmin(user);
  }

  return false;
}

/**
 * Authenticates the request and enforces a custom authorization predicate.
 * Returns HTTP 401 for unauthenticated requests and HTTP 403 for unauthorized callers.
 */
export async function requirePermission(
  req: Request,
  predicate: (user: UserProfile) => boolean,
  forbiddenMessage = 'Forbidden: You do not have permission to perform this action.'
): Promise<{ user: UserProfile; response?: never } | { user?: never; response: NextResponse }> {
  const auth = await requireAuth(req);
  if (auth.response) return auth;

  if (!predicate(auth.user)) {
    return {
      response: NextResponse.json({ error: forbiddenMessage }, { status: 403 }),
    };
  }

  return { user: auth.user };
}

export function forbiddenResponse(message = 'Forbidden: Insufficient permissions.') {
  return NextResponse.json({ error: message }, { status: 403 });
}
