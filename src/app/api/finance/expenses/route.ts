import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ensureSeedData } from '@/lib/seed';
import { canAccessFinance, requirePermission } from '@/lib/auth/rbac';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request) {
  const auth = await requirePermission(
    req,
    (u) => canAccessFinance(u, 'read'),
    'Forbidden: Finance or Super Admin access required to view expenses.'
  );
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();
    const expenses = await prisma.expense.findMany({
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json(expenses);
  } catch (error: any) {
    console.error('[Expenses GET Error]:', error);
    return NextResponse.json({ error: 'Failed to load expenses.' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = await requirePermission(
    req,
    (u) => canAccessFinance(u, 'write'),
    'Forbidden: Finance or Super Admin write access required to record expenses.'
  );
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();
    const body = await req.json();
    const {
      vendor,
      category = 'SOFTWARE',
      amount = 0,
      gstAmount = 0,
      paymentMethod = 'Bank Transfer',
      description,
      department = 'Management',
    } = body;

    if (!vendor || !String(vendor).trim() || Number(amount) <= 0) {
      return NextResponse.json({ error: 'Valid vendor and positive amount are required.' }, { status: 400 });
    }

    const exp = await prisma.expense.create({
      data: {
        date: new Date().toISOString().split('T')[0],
        category: String(category).toUpperCase(),
        vendor: String(vendor).trim(),
        amount: Number(amount),
        gstAmount: Math.max(0, Number(gstAmount) || 0),
        paymentMethod: String(paymentMethod),
        description: description ? String(description).trim() : '',
        department: String(department),
        createdById: auth.user.uid,
        createdByName: auth.user.name,
      },
    });

    return NextResponse.json(exp, { status: 201 });
  } catch (error: any) {
    console.error('[Expenses POST Error]:', error);
    return NextResponse.json({ error: 'Failed to create expense.' }, { status: 500 });
  }
}
