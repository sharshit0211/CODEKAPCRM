import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ensureSeedData } from '@/lib/seed';
import { canAccessDepartment, canAccessFinance, isDepartmentAdmin, requirePermission } from '@/lib/auth/rbac';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

import { DEFAULT_BANK_DETAILS } from '@/lib/bank-details';

const DEFAULT_TERMS = `1. Monthly services are billed in advance per cycle.
2. CGI/Walkthrough charges are payable in advance before execution.
3. Ad budget is to be paid directly by the client to ad platforms.
4. 50% advance on monthly package, remaining 50% before cycle completion.
5. Client must provide required content/references timely to avoid delay.
6. Reports & reviews will be shared weekly.`;

export async function GET(req: Request) {
  const auth = await requirePermission(
    req,
    (u) => canAccessFinance(u, 'read') || canAccessDepartment(u, 'SALES'),
    'Forbidden: Finance or Sales access required to view quotations.'
  );
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();

    const { searchParams } = new URL(req.url);
    if (searchParams.get('nextNumber') === 'true') {
      const allQuotations = await prisma.quotation.findMany({
        select: { quotationNumber: true },
      });
      let maxNum = 0;
      for (const q of allQuotations) {
        const match = q.quotationNumber.match(/(\d+)/);
        if (match) {
          const n = parseInt(match[1], 10);
          if (n > maxNum) maxNum = n;
        }
      }
      const nextNumPart = String(maxNum + 1).padStart(4, '0');
      return NextResponse.json(
        {
          prefix: 'Q',
          nextNumPart,
          suffix: '',
          nextQuotationNumber: `Q${nextNumPart}`,
        },
        {
          headers: {
            'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
            Pragma: 'no-cache',
            Expires: '0',
          },
        }
      );
    }

    let quotations: any[] = [];
    try {
      quotations = await prisma.quotation.findMany({
        orderBy: { createdAt: 'desc' },
      });
    } catch (dbErr) {
      console.warn('[Quotations GET retry]:', dbErr);
      await new Promise((r) => setTimeout(r, 200));
      quotations = await prisma.quotation.findMany({
        orderBy: { createdAt: 'desc' },
      });
    }

    return NextResponse.json(quotations, {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        Pragma: 'no-cache',
        Expires: '0',
      },
    });
  } catch (error: any) {
    console.error('[Quotations GET Error]:', error);
    return NextResponse.json([], {
      status: 200,
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        Pragma: 'no-cache',
        Expires: '0',
      },
    });
  }
}

export async function POST(req: Request) {
  const auth = await requirePermission(
    req,
    (u) => canAccessFinance(u, 'write') || (isDepartmentAdmin(u) && canAccessDepartment(u, 'SALES')),
    'Forbidden: Finance or Sales Admin access required to create quotations.'
  );
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();
    const body = await req.json();

    const {
      clientName,
      clientPhone = '',
      clientEmail = '',
      clientGstin = '',
      billingAddress = '',
      prefix = 'Q',
      quotationNumber: customQNumber,
      suffix = '',
      date,
      validUntil,
      items = [],
      isInterState = false,
      rateType = 'EXCLUSIVE_GST',
      discountBeforeTax = 0,
      discountAfterTax = 0,
      serviceCharge = 0,
      otherCharges = 0,
      autoRoundOff = true,
      notes = '',
      bankDetails = DEFAULT_BANK_DETAILS,
      terms = DEFAULT_TERMS,
      status = 'DRAFT',
    } = body;

    if (!clientName) {
      return NextResponse.json({ error: 'Customer name is required.' }, { status: 400 });
    }

    // Determine quotation number safely avoiding unique collisions
    const allQuotations = await prisma.quotation.findMany({ select: { quotationNumber: true } });
    let maxNum = 0;
    for (const q of allQuotations) {
      const match = q.quotationNumber.match(/(\d+)/);
      if (match) {
        const n = parseInt(match[1], 10);
        if (n > maxNum) maxNum = n;
      }
    }
    const nextAutoNum = `${prefix}${String(maxNum + 1).padStart(4, '0')}${suffix}`;

    let finalQNumber = customQNumber ? customQNumber.trim() : '';
    if (finalQNumber) {
      const existing = await prisma.quotation.findUnique({
        where: { quotationNumber: finalQNumber },
      });
      if (existing) {
        finalQNumber = nextAutoNum;
      }
    } else {
      finalQNumber = nextAutoNum;
    }

    let subtotal = 0;
    const computedItems = items.map((it: any, idx: number) => {
      const qty = Number(it.qty) || 1;
      const rate = Number(it.rate) || 0;
      const gstRate = Number(it.gstRate) || 0;
      let taxable = qty * rate;

      if (it.rateType === 'INCLUSIVE_GST' && gstRate > 0) {
        taxable = Number(((qty * rate) / (1 + gstRate / 100)).toFixed(2));
      }

      const discAmt = it.discountPercent
        ? Number(((taxable * it.discountPercent) / 100).toFixed(2))
        : Number(it.discountAmount) || 0;
      const taxableAfterDisc = Math.max(0, taxable - discAmt);
      const rowTax = Number(((taxableAfterDisc * gstRate) / 100).toFixed(2));
      const total = Number((taxableAfterDisc + rowTax).toFixed(2));

      subtotal += taxableAfterDisc;

      return {
        srNo: idx + 1,
        desc: it.desc || 'Service Item',
        deliverables: it.deliverables || [],
        hsn: it.hsn || '998314',
        mrp: Number(it.mrp) || undefined,
        qty,
        unit: it.unit || 'NOS',
        rate,
        rateType: it.rateType || rateType,
        discountPercent: Number(it.discountPercent) || 0,
        discountAmount: discAmt,
        taxableAmount: taxableAfterDisc,
        gstRate,
        gstAmount: rowTax,
        cessRate: Number(it.cessRate) || 0,
        cessAmount: Number(it.cessAmount) || 0,
        totalAmount: total,
      };
    });

    const finalSubtotal = Number(subtotal.toFixed(2));
    const discBeforeTaxAmt = Number(discountBeforeTax) || 0;
    const taxableAmt = Math.max(0, Number((finalSubtotal - discBeforeTaxAmt).toFixed(2)));

    const totalTax = computedItems.reduce((acc: number, it: any) => acc + (it.gstAmount || 0), 0);
    let cgst = 0;
    let sgst = 0;
    let igst = 0;

    if (isInterState) {
      igst = totalTax;
    } else {
      cgst = Number((totalTax / 2).toFixed(2));
      sgst = Number((totalTax / 2).toFixed(2));
    }

    const totalBeforeExtra = taxableAmt + totalTax + (Number(serviceCharge) || 0) + (Number(otherCharges) || 0) - (Number(discountAfterTax) || 0);

    let roundOff = 0;
    let grandTotal = totalBeforeExtra;
    if (autoRoundOff) {
      grandTotal = Math.round(totalBeforeExtra);
      roundOff = Number((grandTotal - totalBeforeExtra).toFixed(2));
    }

    const effectiveBankDetails = {
      ...DEFAULT_BANK_DETAILS,
      ...(typeof bankDetails === 'object' && bankDetails !== null ? bankDetails : {}),
      accountType: 'Current Account',
      branch: 'Neelam Cinema Road, Gandhi Chowk, Munger - 811201, Bihar',
      branchCode: '02684',
    };

    const created = await prisma.quotation.create({
      data: {
        quotationNumber: finalQNumber,
        prefix,
        suffix,
        date: date || new Date().toISOString().split('T')[0],
        validUntil: validUntil || new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
        clientId: body.clientId || `cli_${Date.now()}`,
        clientName: clientName.trim(),
        clientPhone: clientPhone?.trim() || null,
        clientEmail: clientEmail?.trim() || null,
        clientGstin: clientGstin?.trim() || null,
        billingAddress: billingAddress?.trim() || null,
        itemsJson: JSON.stringify(computedItems),
        subtotal: finalSubtotal,
        taxableAmount: taxableAmt,
        cgst,
        sgst,
        igst,
        taxAmount: totalTax,
        discountBeforeTax: discBeforeTaxAmt,
        discountAfterTax: Number(discountAfterTax) || 0,
        serviceCharge: Number(serviceCharge) || 0,
        otherCharges: Number(otherCharges) || 0,
        roundOff,
        autoRoundOff,
        totalAmount: grandTotal,
        currency: 'INR',
        status,
        notes: notes?.trim() || null,
        bankDetails: JSON.stringify(effectiveBankDetails),
        terms: terms?.trim() || DEFAULT_TERMS,
      },
    });

    return NextResponse.json(created);
  } catch (error: any) {
    console.error('[Quotations POST Error]:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
