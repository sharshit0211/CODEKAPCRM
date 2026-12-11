import { NextResponse } from 'next/server';
import { prisma } from '../../../lib/prisma';
import { ensureSeedData } from '../../../lib/seed';
import { requireAuth } from '../../../lib/auth/server-auth';
import {
  canAccessDepartment,
  isDepartmentAdmin,
  isSuperAdmin,
  requirePermission,
} from '../../../lib/auth/rbac';

function generateClientCode(name: string): string {
  const clean = name.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 4) || 'CLI';
  const randomNum = Math.floor(1000 + Math.random() * 9000);
  return `CK-${clean}-${randomNum}`;
}

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request) {
  const auth = await requireAuth(req);
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();
    const clients = await prisma.client.findMany({
      orderBy: { createdAt: 'desc' },
    });
    return NextResponse.json(clients);
  } catch (error: any) {
    console.error('[Clients GET Error]:', error);
    return NextResponse.json({ error: 'Failed to load clients.' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = await requirePermission(
    req,
    (u) =>
      isSuperAdmin(u) ||
      isDepartmentAdmin(u) ||
      canAccessDepartment(u, 'SALES') ||
      canAccessDepartment(u, 'MARKETING'),
    'Forbidden: You do not have permission to create clients.'
  );
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();
    const data = await req.json();

    if (!data.name || !String(data.name).trim()) {
      return NextResponse.json({ error: 'Client name is required.' }, { status: 400 });
    }

    const clientCode = (data.clientCode && data.clientCode.trim())
      ? data.clientCode.trim().toUpperCase()
      : generateClientCode(data.name);

    const clientData = {
      name: String(data.name).trim(),
      businessName: data.businessName || String(data.name).trim(),
      clientCode: clientCode,
      githubRepo: data.githubRepo || '',
      deploymentUrl: data.deploymentUrl || '',
      status: data.status || 'ACTIVE',
      website: data.website || '',
      industry: data.industry || 'General',
      country: data.country || 'Canada',
      province: data.province || 'Ontario',
      city: data.city || 'Toronto',
      contactName: data.contactName || '',
      contactEmail: data.contactEmail || '',
      contactPhone: data.contactPhone || '',
      description: data.description || '',
      brandTone: data.brandTone || 'Professional, Modern',
      logoUrl: data.logoUrl || `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(data.name)}`,
    };

    const newClient = await prisma.client.create({
      data: clientData,
    });

    await prisma.auditLog
      .create({
        data: {
          userId: auth.user.uid,
          userName: auth.user.name,
          action: `Added new client/business: ${newClient.name} [Code: ${newClient.clientCode}]`,
          status: 'SUCCESS',
          details: `Code: ${newClient.clientCode}`,
        },
      })
      .catch(() => null);

    return NextResponse.json(newClient, { status: 201 });
  } catch (error: any) {
    console.error('[Clients POST Error]:', error);
    return NextResponse.json({ error: 'Failed to create client.' }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const auth = await requirePermission(
    req,
    (u) =>
      isSuperAdmin(u) ||
      isDepartmentAdmin(u) ||
      canAccessDepartment(u, 'SALES') ||
      canAccessDepartment(u, 'MARKETING'),
    'Forbidden: You do not have permission to update clients.'
  );
  if (auth.response) return auth.response;

  try {
    const data = await req.json();
    const { id, ...updateFields } = data;
    if (!id) {
      return NextResponse.json({ error: 'Client ID is required' }, { status: 400 });
    }

    const updatedClient = await prisma.client.update({
      where: { id },
      data: {
        ...(updateFields.name && { name: updateFields.name }),
        ...(updateFields.businessName !== undefined && { businessName: updateFields.businessName }),
        ...(updateFields.clientCode !== undefined && { clientCode: updateFields.clientCode }),
        ...(updateFields.githubRepo !== undefined && { githubRepo: updateFields.githubRepo }),
        ...(updateFields.deploymentUrl !== undefined && { deploymentUrl: updateFields.deploymentUrl }),
        ...(updateFields.status !== undefined && { status: updateFields.status }),
        ...(updateFields.website !== undefined && { website: updateFields.website }),
        ...(updateFields.industry && { industry: updateFields.industry }),
        ...(updateFields.country !== undefined && { country: updateFields.country }),
        ...(updateFields.province !== undefined && { province: updateFields.province }),
        ...(updateFields.city !== undefined && { city: updateFields.city }),
        ...(updateFields.contactName !== undefined && { contactName: updateFields.contactName }),
        ...(updateFields.contactEmail !== undefined && { contactEmail: updateFields.contactEmail }),
        ...(updateFields.contactPhone !== undefined && { contactPhone: updateFields.contactPhone }),
        ...(updateFields.description !== undefined && { description: updateFields.description }),
        ...(updateFields.brandTone !== undefined && { brandTone: updateFields.brandTone }),
        ...(updateFields.logoUrl !== undefined && { logoUrl: updateFields.logoUrl }),
      },
    });

    await prisma.auditLog
      .create({
        data: {
          userId: auth.user.uid,
          userName: auth.user.name,
          action: `Updated client/business: ${updatedClient.name}`,
          status: 'SUCCESS',
          details: `Code: ${updatedClient.clientCode || 'N/A'}`,
        },
      })
      .catch(() => null);

    return NextResponse.json(updatedClient);
  } catch (error: any) {
    console.error('[Clients PATCH Error]:', error);
    return NextResponse.json({ error: 'Failed to update client.' }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const auth = await requirePermission(
    req,
    isSuperAdmin,
    'Forbidden: Only Super Admin can delete clients.'
  );
  if (auth.response) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) {
      return NextResponse.json({ error: 'Client ID is required' }, { status: 400 });
    }

    await prisma.client.delete({
      where: { id },
    });

    return NextResponse.json({ success: true, message: 'Client removed successfully' });
  } catch (error: any) {
    console.error('[Clients DELETE Error]:', error);
    return NextResponse.json({ error: 'Failed to delete client.' }, { status: 500 });
  }
}
