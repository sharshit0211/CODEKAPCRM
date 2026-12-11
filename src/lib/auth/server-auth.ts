import { NextResponse } from 'next/server';
import { adminAuth } from '../firebase/admin';
import { UserProfile, UserRole } from '../types';

export interface AuthVerificationResult {
  authenticated: boolean;
  user?: UserProfile;
  error?: string;
  statusCode?: number;
}

const EXPECTED_PROJECT_ID =
  process.env.FIREBASE_ADMIN_PROJECT_ID ||
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
  '';

/**
 * Verifies a Firebase ID Token from the Authorization: Bearer <token> header
 * using Firebase Admin SDK (signature, expiry, revocation, issuer, audience),
 * then loads the authoritative user record and role from MongoDB via Prisma.
 *
 * Never trusts client-controlled headers (X-User-Id, X-User-Role, X-User-Email),
 * never decodes unverified JWT payloads, and never falls back to default/admin profiles.
 */
export async function verifyServerAuth(req: Request): Promise<AuthVerificationResult> {
  const authHeader = req.headers.get('Authorization') || req.headers.get('authorization');

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {
      authenticated: false,
      error: 'Unauthorized: Missing or malformed Authorization Bearer token.',
      statusCode: 401,
    };
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return {
      authenticated: false,
      error: 'Unauthorized: Empty authentication token.',
      statusCode: 401,
    };
  }

  if (!adminAuth) {
    console.error('[ServerAuth] Firebase Admin SDK is not initialized. Failing closed.');
    return {
      authenticated: false,
      error: 'Authentication service unavailable.',
      statusCode: 500,
    };
  }

  let decodedUid: string;
  let decodedEmail: string | null = null;

  try {
    const decodedToken = await adminAuth.verifyIdToken(token, true);

    if (EXPECTED_PROJECT_ID) {
      const expectedIssuer = `https://securetoken.google.com/${EXPECTED_PROJECT_ID}`;
      if (decodedToken.aud !== EXPECTED_PROJECT_ID || decodedToken.iss !== expectedIssuer) {
        return {
          authenticated: false,
          error: 'Unauthorized: Token audience or issuer mismatch.',
          statusCode: 401,
        };
      }
    }

    decodedUid = decodedToken.uid;
    decodedEmail = decodedToken.email ? decodedToken.email.toLowerCase().trim() : null;
  } catch (err: any) {
    const code = err?.code || '';
    const isExpired =
      code === 'auth/id-token-expired' ||
      code === 'auth/id-token-revoked' ||
      (err?.message || '').toLowerCase().includes('expired');

    return {
      authenticated: false,
      error: isExpired
        ? 'Unauthorized: Authentication token has expired or been revoked.'
        : 'Unauthorized: Invalid authentication token.',
      statusCode: 401,
    };
  }

  try {
    const { prisma } = await import('@/lib/prisma');

    const orConditions: any[] = [{ id: decodedUid }];
    if (decodedEmail) {
      orConditions.push({ email: decodedEmail });
    }

    const dbUser = await prisma.user.findFirst({
      where: { OR: orConditions },
    });

    if (!dbUser) {
      return {
        authenticated: false,
        error: 'Forbidden: User account is not registered in CodeKap CRM.',
        statusCode: 403,
      };
    }

    let department = dbUser.department || 'Development';
    let avatar = dbUser.avatar || '';
    let employeeStatus = 'ACTIVE';

    try {
      const emp = await prisma.employee.findFirst({
        where: { email: dbUser.email.toLowerCase().trim() },
      });
      if (emp) {
        if (emp.department) department = emp.department;
        if (!avatar && emp.avatar) avatar = emp.avatar;
        if (emp.status) employeeStatus = emp.status;
      }
    } catch {
      // Employee lookup is optional enrichment; proceed with User record
    }

    if (employeeStatus === 'INACTIVE' || employeeStatus === 'SUSPENDED' || employeeStatus === 'DISABLED') {
      return {
        authenticated: false,
        error: 'Forbidden: Account is suspended or inactive.',
        statusCode: 403,
      };
    }

    const normalizedRole = normalizeUserRole(dbUser.role);

    const userProfile: UserProfile = {
      uid: dbUser.id,
      name: dbUser.name,
      email: dbUser.email,
      username: dbUser.email.split('@')[0],
      role: normalizedRole,
      status: 'ACTIVE',
      emailVerified: true,
      createdAt: dbUser.createdAt.toISOString(),
      updatedAt: dbUser.updatedAt.toISOString(),
      avatar,
      title: dbUser.title,
      department,
    };

    return { authenticated: true, user: userProfile };
  } catch (dbErr) {
    console.error('[ServerAuth] Database lookup error:', dbErr);
    return {
      authenticated: false,
      error: 'Internal server error while verifying user account.',
      statusCode: 500,
    };
  }
}

function normalizeUserRole(rawRole: string | null | undefined): UserRole {
  const upper = (rawRole || '').toUpperCase().trim();
  if (upper === 'ADMIN' || upper === 'SUPER_ADMIN') return 'ADMIN';
  if (upper === 'MANAGER' || upper === 'DEPT_HEAD') return 'MANAGER';
  if (upper === 'VIEWER') return 'VIEWER';
  return 'TEAM_MEMBER';
}

/**
 * Requires caller to be authenticated AND have one of the allowed roles.
 */
export async function verifyRolePermission(
  req: Request,
  allowedRoles: UserRole[]
): Promise<AuthVerificationResult> {
  const authResult = await verifyServerAuth(req);
  if (!authResult.authenticated || !authResult.user) {
    return authResult;
  }

  const userRole = authResult.user.role;
  if (!allowedRoles.includes(userRole)) {
    return {
      authenticated: false,
      user: authResult.user,
      error: `Forbidden: Insufficient permissions for this operation.`,
      statusCode: 403,
    };
  }

  return authResult;
}

/**
 * Enforces Super Admin (ADMIN) only access.
 */
export async function verifySuperAdminAuth(req: Request): Promise<AuthVerificationResult> {
  return verifyRolePermission(req, ['ADMIN']);
}

/**
 * Enforces Admin / Department Manager route access.
 */
export async function verifyAdminAuth(req: Request): Promise<AuthVerificationResult> {
  return verifyRolePermission(req, ['ADMIN', 'MANAGER']);
}

/**
 * Convenience helper for API routes: returns either { user } or { response: NextResponse }.
 */
export async function requireAuth(
  req: Request,
  allowedRoles?: UserRole[]
): Promise<{ user: UserProfile; response?: never } | { user?: never; response: NextResponse }> {
  const result = allowedRoles
    ? await verifyRolePermission(req, allowedRoles)
    : await verifyServerAuth(req);

  if (!result.authenticated || !result.user) {
    return {
      response: NextResponse.json(
        { error: result.error || 'Unauthorized' },
        { status: result.statusCode || 401 }
      ),
    };
  }

  return { user: result.user };
}
