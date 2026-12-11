import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ensureSeedData } from '@/lib/seed';
import { numberToIndianWords } from '@/lib/invoice-utils';
import { canAccessFinance, requirePermission } from '@/lib/auth/rbac';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const VALID_PO_STATUSES = new Set(['DRAFT', 'ISSUED', 'APPROVED', 'CANCELLED']);
const VALID_GST_RATES = new Set([0, 5, 12, 18, 28]);

const DEFAULT_PO_TERMS = `1. Payment Terms: Net 15 Days from the date of invoice.
2. Delivery Timeline: As per agreed schedule mentioned above.
3. Scope of Work: As per the agreed quotation / project details.
4. GST: Applicable GST is charged as per statutory guidelines.
5. Warranty: As per vendor terms and conditions.
6. Validity: This PO is valid for 30 days from the date of issue.`;

async function computeNextPONumber(year: number): Promise<string> {
  const allPOs = await prisma.purchaseOrder.findMany({
    select: { poNumber: true },
  });

  let maxNum = 0;
  const regex = new RegExp(`CK-PO-${year}-(\\d+)`, 'i');

  for (const po of allPOs) {
    const match = po.poNumber.match(regex);
    if (match) {
      const num = parseInt(match[1], 10);
      if (num > maxNum) maxNum = num;
    } else {
      const generalMatch = po.poNumber.match(/CK-PO-\d{4}-(\d+)/i);
      if (generalMatch) {
        const num = parseInt(generalMatch[1], 10);
        if (num > maxNum) maxNum = num;
      }
    }
  }

  return `CK-PO-${year}-${String(maxNum + 1).padStart(3, '0')}`;
}

export async function GET(req: Request) {
  const auth = await requirePermission(
    req,
    (u) => canAccessFinance(u, 'read'),
    'Forbidden: Finance or Super Admin access required to view Purchase Orders.'
  );
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();

    const { searchParams } = new URL(req.url);
    const currentYear = new Date().getFullYear();

    if (searchParams.get('nextNumber') === 'true') {
      const nextPONumber = await computeNextPONumber(currentYear);
      const seqMatch = nextPONumber.match(/(\d+)$/);
      return NextResponse.json({
        nextPONumber,
        year: currentYear,
        sequence: seqMatch ? parseInt(seqMatch[1], 10) : 1,
      });
    }

    const purchaseOrders = await prisma.purchaseOrder.findMany({
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json(purchaseOrders, {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    });
  } catch (error: any) {
    console.error('[Purchase Orders GET Error]:', error);
    return NextResponse.json({ error: 'Failed to load purchase orders.' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = await requirePermission(
    req,
    (u) => canAccessFinance(u, 'write'),
    'Forbidden: Finance or Super Admin write access required to create Purchase Orders.'
  );
  if (auth.response) return auth.response;

  try {
    await ensureSeedData();
    const body = await req.json();

    const {
      poNumber: requestedPONumber,
      orderDate = new Date().toISOString().split('T')[0],
      expectedDeliveryDate = '',
      paymentTerms = 'Net 15 Days',
      poValidity = '30 Days',
      projectRefNo = '',
      deliveryTerms = 'As per agreed schedule',
      modeOfTransport = 'By Courier / Transport',
      remarks = '',
      status = 'DRAFT',

      vendorId = null,
      vendorName,
      vendorAddress = '',
      vendorGstin = '',
      vendorEmail = '',
      vendorPhone = '',

      buyerName = 'CODEKAPS DIGITAL INNOVATIONS PVT. LTD.',
      buyerAddress = 'A-12, Sector 4, Noida, Uttar Pradesh – 201301\nIndia',
      buyerGstin = '03AAMCC6345B1Z0',
      buyerPhone = '7528835379',
      buyerEmail = 'info@codekap.in',

      items = [],
      isInterState = true,
      showBankDetails = true,
      bankDetailsJson = null,
      terms = DEFAULT_PO_TERMS,
      signatoryName = 'Authorized Signatory',
      signatoryCompany = 'CODEKAPS DIGITAL INNOVATIONS PRIVATE LIMITED',
      signatureUrl = '/images/aman-signature.png',
      notes = '',
    } = body;

    if (!vendorName || !String(vendorName).trim()) {
      return NextResponse.json({ error: 'Vendor name is required.' }, { status: 400 });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ error: 'At least one line item is required.' }, { status: 400 });
    }

    const normalizedStatus = String(status || 'DRAFT').toUpperCase();
    if (!VALID_PO_STATUSES.has(normalizedStatus)) {
      return NextResponse.json({ error: 'Invalid PO status.' }, { status: 400 });
    }

    // Validate & compute line items
    let subtotal = 0;
    let totalDiscount = 0;
    let taxableAmount = 0;
    let cgstTotal = 0;
    let sgstTotal = 0;
    let igstTotal = 0;

    const computedItems = items.map((it: any, idx: number) => {
      const qty = Math.max(0.01, Number(it.qty) || 1);
      const unitPrice = Math.max(0, Number(it.unitPrice ?? it.rate) || 0);
      const discount = Math.max(0, Number(it.discount) || 0);
      const lineTaxable = Math.max(0, Number((qty * unitPrice - discount).toFixed(2)));
      const rawGst = Number(it.gstRate) || 0;
      const gstRate = VALID_GST_RATES.has(rawGst) ? rawGst : Math.max(0, Math.min(28, rawGst));

      let cgstRate = 0;
      let cgstAmount = 0;
      let sgstRate = 0;
      let sgstAmount = 0;
      let igstRate = 0;
      let igstAmount = 0;

      if (gstRate > 0) {
        if (isInterState) {
          igstRate = gstRate;
          igstAmount = Number(((lineTaxable * igstRate) / 100).toFixed(2));
        } else {
          cgstRate = Number((gstRate / 2).toFixed(2));
          cgstAmount = Number(((lineTaxable * cgstRate) / 100).toFixed(2));
          sgstRate = cgstRate;
          sgstAmount = Number(((lineTaxable * sgstRate) / 100).toFixed(2));
        }
      }

      const totalAmount = Number((lineTaxable + igstAmount + cgstAmount + sgstAmount).toFixed(2));

      subtotal += qty * unitPrice;
      totalDiscount += discount;
      taxableAmount += lineTaxable;
      cgstTotal += cgstAmount;
      sgstTotal += sgstAmount;
      igstTotal += igstAmount;

      return {
        srNo: idx + 1,
        description: String(it.description || it.desc || 'Service / Good Item').trim(),
        deliverables: Array.isArray(it.deliverables) ? it.deliverables : (it.deliverables ? [String(it.deliverables)] : []),
        hsn: String(it.hsn || '998365').trim(),
        qty,
        unit: it.unit || 'NOS',
        unitPrice,
        discount,
        taxableAmount: lineTaxable,
        gstRate,
        cgstRate,
        cgstAmount,
        sgstRate,
        sgstAmount,
        igstRate,
        igstAmount,
        totalAmount,
      };
    });

    const finalSubtotal = Number(subtotal.toFixed(2));
    const finalTotalDiscount = Number(totalDiscount.toFixed(2));
    const finalTaxable = Number(taxableAmount.toFixed(2));
    const finalCgst = Number(cgstTotal.toFixed(2));
    const finalSgst = Number(sgstTotal.toFixed(2));
    const finalIgst = Number(igstTotal.toFixed(2));
    const grandTotal = Number((finalTaxable + finalCgst + finalSgst + finalIgst).toFixed(2));
    const amountInWords = numberToIndianWords(grandTotal);

    // Concurrent-safe PO creation with P2002 retry
    const currentYear = new Date().getFullYear();
    let candidatePONumber = (requestedPONumber || '').trim() || (await computeNextPONumber(currentYear));
    let createdPO: any = null;

    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        createdPO = await prisma.purchaseOrder.create({
          data: {
            poNumber: candidatePONumber,
            orderDate,
            expectedDeliveryDate: expectedDeliveryDate || null,
            paymentTerms,
            poValidity,
            projectRefNo: projectRefNo || null,
            deliveryTerms,
            modeOfTransport,
            remarks: remarks || null,
            status: normalizedStatus,
            vendorId,
            vendorName: String(vendorName).trim(),
            vendorAddress: vendorAddress ? String(vendorAddress).trim() : null,
            vendorGstin: vendorGstin ? String(vendorGstin).trim().toUpperCase() : null,
            vendorEmail: vendorEmail ? String(vendorEmail).trim() : null,
            vendorPhone: vendorPhone ? String(vendorPhone).trim() : null,
            buyerName,
            buyerAddress,
            buyerGstin,
            buyerPhone,
            buyerEmail,
            itemsJson: JSON.stringify(computedItems),
            isInterState: Boolean(isInterState),
            subtotal: finalSubtotal,
            totalDiscount: finalTotalDiscount,
            taxableAmount: finalTaxable,
            cgstTotal: finalCgst,
            sgstTotal: finalSgst,
            igstTotal: finalIgst,
            grandTotal,
            amountInWords,
            showBankDetails: Boolean(showBankDetails),
            bankDetailsJson: bankDetailsJson ? JSON.stringify(bankDetailsJson) : null,
            terms: terms || DEFAULT_PO_TERMS,
            signatoryName,
            signatoryCompany,
            signatureUrl,
            notes: notes || null,
            createdById: auth.user.uid,
            createdByName: auth.user.name,
          },
        });
        break;
      } catch (err: any) {
        if (err?.code === 'P2002' && attempt < 4) {
          candidatePONumber = await computeNextPONumber(currentYear);
          continue;
        }
        throw err;
      }
    }

    return NextResponse.json(createdPO, { status: 201 });
  } catch (error: any) {
    console.error('[Purchase Orders POST Error]:', error);
    return NextResponse.json({ error: 'Failed to create Purchase Order.' }, { status: 500 });
  }
}

