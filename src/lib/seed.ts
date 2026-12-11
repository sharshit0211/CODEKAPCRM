import { prisma } from './prisma';

let isSeeded = false;
let seedPromise: Promise<void> | null = null;

export async function ensureSeedData() {
  if (isSeeded) return;
  if (seedPromise) return seedPromise;

  seedPromise = (async () => {
    try {
      

    // 1. Ensure Super Admin (Aman Sir)
    const existingAman = await prisma.user.findFirst({
      where: {
        OR: [
          { email: 'aman@codekap.com' },
          { id: 'usr_aman' }
        ]
      },
    });

    if (!existingAman) {
      await prisma.user.create({
        data: {
          id: 'usr_aman',
          name: 'Aman Sir',
          email: 'aman@codekap.com',
          role: 'ADMIN',
          title: 'Super Admin / Founder & CEO',
          department: 'Administration & Management',
          avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
        },
      });
    } else if (!existingAman.department) {
      await prisma.user.update({
        where: { id: existingAman.id },
        data: { department: 'Administration & Management' }
      }).catch(() => null);
    }

    // 2. Ensure Active Super Admin Passcode (AGENT-7788) & Developer Passcode (AGENT-5829)
    try {
      const existingInvite = await prisma.invitation.findFirst({
        where: { passcode: 'AGENT-7788' },
      });
      if (!existingInvite) {
        const expiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000); // 90 days
        await prisma.invitation.create({
          data: {
            email: 'admin@codekap.com',
            name: 'Workspace Joining Invite',
            role: 'ADMIN',
            department: 'Administration & Management',
            passcode: 'AGENT-7788',
            status: 'PENDING',
            invitedBy: 'usr_aman',
            invitedByName: 'Aman Sir',
            message: 'Official joining passcode for Codekap marketing workspace.',
            expiresAt,
          },
        });
      }

      const existingHarshit8517 = await prisma.invitation.findFirst({
        where: { passcode: 'AGENT-8517' },
      });
      if (!existingHarshit8517) {
        const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
        await prisma.invitation.create({
          data: {
            email: 'sharshit.0211@gmail.com',
            name: 'Harshit Singh',
            role: 'DEVELOPER',
            department: 'Development',
            passcode: 'AGENT-8517',
            status: 'PENDING',
            invitedBy: 'usr_aman',
            invitedByName: 'Aman Sir (Super Admin)',
            message: 'Welcome to CodeKap OS workspace! Use this passcode to register and activate your account.',
            expiresAt,
          },
        });
      }

      const existingHarshitInvite = await prisma.invitation.findFirst({
        where: { passcode: 'AGENT-5829' },
      });
      if (!existingHarshitInvite) {
        const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000); // 14 days
        await prisma.invitation.create({
          data: {
            email: 'sharshit.0211@gmail.com',
            name: 'Harshit',
            role: 'DEVELOPER',
            department: 'Development',
            passcode: 'AGENT-5829',
            status: 'PENDING',
            invitedBy: 'usr_aman',
            invitedByName: 'Aman Sir (Super Admin)',
            message: 'Welcome to CodeKap OS workspace! Use this passcode to register and activate your account.',
            expiresAt,
          },
        });
      }
    } catch (inviteSeedErr) {
      console.warn('[Seed Invites Warning]:', inviteSeedErr);
    }

    // 3. Ensure Core Departments
    const deptCount = await prisma.department.count();
    if (deptCount === 0) {
      await prisma.department.createMany({
        data: [
          { name: 'Sales & Business Development', headName: 'Aman Sir', description: 'Lead generation, sales pipeline, quotation negotiation & client onboarding' },
          { name: 'Development', headName: 'Lead Architect', description: 'Web app development, Next.js architecture, frontend/backend engineering & QA' },
          { name: 'Digital Marketing', headName: 'Marketing Lead', description: 'SEO, Google Ads, Meta Reels/Banners, performance marketing & creative campaigns' },
          { name: 'Administration & Management', headName: 'Aman Sir', description: 'Finance, GST invoicing, employee management, SOPs and business reporting' },
        ],
      });
    }

    // 3b. Ensure Initial Employees in SQLite Employee Table (Persistent DB Records)
    const empCount = await prisma.employee.count();
    if (empCount === 0) {
      const dbAman = await prisma.user.findFirst({
        where: { email: 'aman@codekap.com' },
      });
      await prisma.employee.createMany({
        data: [
          {
            id: 'emp_01',
            employeeId: 'CK-EMP-001',
            name: 'Aman Sir',
            email: 'aman@codekap.com',
            phone: '+91 98765 43210',
            department: 'Administration & Management',
            designation: 'Founder & CEO',
            role: 'SUPER_ADMIN',
            joiningDate: '2025-01-01',
            status: 'ACTIVE',
            workloadScore: 40,
            avatar: dbAman?.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
          },
          {
            id: 'emp_02',
            employeeId: 'CK-EMP-002',
            name: 'Harshit Singh',
            email: 'harshitsingh19622@gmail.com',
            phone: '+91 91234 56789',
            department: 'Development',
            designation: 'Lead Architect / Senior Engineer',
            role: 'DEPT_HEAD',
            managerName: 'Aman Sir',
            joiningDate: '2025-06-15',
            status: 'ACTIVE',
            workloadScore: 85,
            avatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=harshit',
          },
          {
            id: 'emp_03',
            employeeId: 'CK-EMP-003',
            name: 'Pooja Sharma',
            email: 'pooja.sharma@codekap.com',
            phone: '+91 98111 22334',
            department: 'Digital Marketing',
            designation: 'Performance Marketing Strategist',
            role: 'EMPLOYEE',
            managerName: 'Aman Sir',
            joiningDate: '2025-08-01',
            status: 'ACTIVE',
            workloadScore: 60,
            avatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=pooja',
          },
        ],
      });
    }

    // 4. Ensure Core SOP Templates
    const sopCount = await prisma.sOP.count();
    if (sopCount === 0) {
      await prisma.sOP.createMany({
        data: [
          {
            code: 'SOP-DEV-01',
            title: 'Fullstack Web Application Development SOP',
            department: 'Development',
            service: 'Custom Web Application',
            purpose: 'Standardize end-to-end web engineering from requirement SRS to deployment.',
            instructions: 'Follow standard Next.js + Tailwind + PostgreSQL architecture. Validate responsive layouts, write API tests, and secure role authorizations.',
            checklistJson: JSON.stringify([
              '1. Requirement Gathering & SRS Review',
              '2. UI/UX Wireframing & Design Signoff',
              '3. Database Schema & Prisma Migration',
              '4. API Endpoints & Server-Side Security Guard',
              '5. Frontend Component Assembly & Responsive Layout QA',
              '6. Client Demo & Feedback Iteration',
              '7. Production Deployment & Monitoring Setup'
            ]),
            requiredProof: 'Live deployment URL + GitHub PR Link + QA Checklist Signoff',
            expectedDurationHours: 40,
            responsibleRole: 'EMPLOYEE',
          },
          {
            code: 'SOP-MKT-01',
            title: 'Performance Digital Marketing & Google/Meta Ads SOP',
            department: 'Digital Marketing',
            service: 'Performance Marketing',
            purpose: 'Drive predictable lead generation and brand awareness with measurable ROAS.',
            instructions: 'Create conversion-focused visual creatives, setup UTM campaign tracking, configure conversion pixels, and monitor daily spend vs CPA.',
            checklistJson: JSON.stringify([
              '1. Audience Research & Competitor Benchmark',
              '2. Creative Visual Direction & Copywriting',
              '3. Conversion Pixel & Conversion Tracking Setup',
              '4. Campaign Setup in Ads Manager with Daily Budget',
              '5. A/B Testing Headings and Creatives',
              '6. Weekly Performance Optimization & CPA Audit',
              '7. Monthly Client Performance Report'
            ]),
            requiredProof: 'Ads Manager Screenshot + Lead Export Sheet + Monthly ROI Dashboard',
            expectedDurationHours: 20,
            responsibleRole: 'EMPLOYEE',
          }
        ],
      });
    }

    // 5. Ensure Premier Clients (Aura Vital Star & Jeevansphere) for KAIRO Social
    const existingAura = await prisma.client.findFirst({
      where: {
        OR: [
          { name: 'Aura Vital Star' },
          { id: 'cli_auravitalstar_01' }
        ]
      }
    });

    let auraId = existingAura?.id || 'cli_auravitalstar_01';

    if (!existingAura) {
      const createdAura = await prisma.client.create({
        data: {
          id: 'cli_auravitalstar_01',
          name: 'Aura Vital Star',
          businessName: 'Aura Vital Star Wellness & Aesthetics',
          website: 'https://auravitalstar.com',
          industry: 'Holistic Wellness & Luxury Aesthetic Care',
          country: 'Canada',
          province: 'Ontario',
          city: 'Brampton',
          contactName: 'Aura Vital Management',
          contactEmail: 'contact@auravitalstar.com',
          contactPhone: '+1 (905) 555-0199',
          clientCode: 'CK-AURA-8821',
          githubRepo: 'https://github.com/codekap/aura-vital-star',
          deploymentUrl: 'https://auravitalstar.com',
          status: 'ACTIVE',
          description: 'Aura Vital Star provides premium holistic wellness, vitality treatments, restorative therapies, and aesthetic rejuvenation in the Greater Toronto Area.',
          brandTone: 'Sophisticated, Calming, Inspiring, High-End Wellness',
          logoUrl: 'https://images.unsplash.com/photo-1540555700478-4be289fbecef?w=150&auto=format&fit=crop&q=80',
        }
      });
      auraId = createdAura.id;
    }

    // Ensure Aura Vital Star Social Client Config
    const existingAuraConfig = await prisma.socialClientConfig.findFirst({
      where: { clientId: auraId }
    });
    if (!existingAuraConfig) {
      await prisma.socialClientConfig.create({
        data: {
          clientId: auraId,
          defaultLocation: 'Aura Vital Star, Brampton',
          defaultTimezone: 'America/Toronto',
          brandTone: 'Sophisticated, Calming, Inspiring, High-End Wellness',
          defaultHashtagsJson: JSON.stringify(['#AuraVitalStar', '#BramptonWellness', '#LuxurySpaBrampton', '#OntarioHealth', '#HolisticVitality']),
          autoHashtags: true,
        }
      });
    }

    // Ensure Aura Vital Star Social Accounts (Instagram & Facebook)
    const existingAuraIG = await prisma.socialAccount.findFirst({
      where: { clientId: auraId, platform: 'INSTAGRAM' }
    });
    if (!existingAuraIG) {
      await prisma.socialAccount.create({
        data: {
          clientId: auraId,
          platform: 'INSTAGRAM',
          accountType: 'PROFESSIONAL',
          accountId: 'ig_auravitalstar_991',
          username: '@auravitalstar',
          pageName: 'Aura Vital Star Official',
          profilePictureUrl: 'https://images.unsplash.com/photo-1540555700478-4be289fbecef?w=150&auto=format&fit=crop&q=80',
          isConnected: true,
          connectionHealth: 'HEALTHY',
          healthMessage: 'Meta Graph API v20.0 token active & healthy',
          connectedById: 'usr_aman',
          connectedByName: 'Aman Sir',
          lastSyncAt: new Date(),
        }
      });
    }

    const existingAuraFB = await prisma.socialAccount.findFirst({
      where: { clientId: auraId, platform: 'FACEBOOK' }
    });
    if (!existingAuraFB) {
      await prisma.socialAccount.create({
        data: {
          clientId: auraId,
          platform: 'FACEBOOK',
          accountType: 'PAGE',
          accountId: 'fb_page_auravitalstar_882',
          username: 'Aura Vital Star',
          pageName: 'Aura Vital Star Brampton',
          profilePictureUrl: 'https://images.unsplash.com/photo-1540555700478-4be289fbecef?w=150&auto=format&fit=crop&q=80',
          isConnected: true,
          connectionHealth: 'HEALTHY',
          healthMessage: 'Meta Page Publishing permissions granted',
          connectedById: 'usr_aman',
          connectedByName: 'Aman Sir',
          lastSyncAt: new Date(),
        }
      });
    }

    // Ensure Jeevansphere client and config
    const existingJeevan = await prisma.client.findFirst({
      where: {
        OR: [
          { name: 'Jeevansphere' },
          { id: 'cli_jeevansphere_default' }
        ]
      }
    });

    let jeevanId = existingJeevan?.id || 'cli_jeevansphere_default';
    if (!existingJeevan) {
      const createdJeevan = await prisma.client.create({
        data: {
          id: 'cli_jeevansphere_default',
          name: 'Jeevansphere',
          businessName: 'Jeevansphere Eye Care & Healthcare',
          website: 'http://jeevansphere.com/',
          industry: 'Eye Care / Healthcare Platform',
          country: 'India',
          province: 'Delhi',
          city: 'Connaught Place, New Delhi',
          contactName: 'Deepak Yadav',
          contactEmail: 'jeevansphere@com.in',
          contactPhone: '9690922001',
          clientCode: 'CK-JEEV-2001',
          githubRepo: 'https://github.com/harshito0/AIMarketing',
          deploymentUrl: 'http://jeevansphere.com/',
          status: 'ACTIVE',
          description: 'JeevanSphere connects patients with premier eye surgery, laser vision correction, and specialized healthcare treatments across Delhi NCR.',
          brandTone: 'Compassionate, Authoritative, High-Converting Medical',
          logoUrl: 'https://api.dicebear.com/7.x/identicon/svg?seed=Jeevansphere',
        }
      });
      jeevanId = createdJeevan.id;
    }

    const existingJeevanConfig = await prisma.socialClientConfig.findFirst({
      where: { clientId: jeevanId }
    });
    if (!existingJeevanConfig) {
      await prisma.socialClientConfig.create({
        data: {
          clientId: jeevanId,
          defaultLocation: 'Jeevansphere Clinic, CP New Delhi',
          defaultTimezone: 'Asia/Kolkata',
          brandTone: 'Compassionate, Authoritative, High-Converting Medical',
          defaultHashtagsJson: JSON.stringify(['#Jeevansphere', '#DelhiEyeCare', '#LasikDelhi', '#ClearVision']),
          autoHashtags: true,
        }
      });
    }

    // -------------------------------------------------------------
    // Seed Real Procurement Vendors
    // -------------------------------------------------------------
    const seedVendors = [
      {
        id: 'ven_abc_tech_01',
        name: 'ABC Technologies Pvt. Ltd.',
        contactPerson: 'Rajesh Sharma',
        email: 'sales@abctech.in',
        phone: '+91-9876543210',
        gstin: '09ABCDE1234F1Z5',
        address: '123 Business Park, Sector 62, Noida, Uttar Pradesh - 201309\nIndia',
        city: 'Noida',
        state: 'Uttar Pradesh',
        pincode: '201309',
        category: 'SERVICE',
        status: 'ACTIVE',
        notes: 'Primary IT infrastructure & web development vendor partner',
      },
      {
        id: 'ven_aws_india_02',
        name: 'Amazon Web Services India Pvt Ltd',
        contactPerson: 'Enterprise Cloud Accounts',
        email: 'aws-india-billing@amazon.com',
        phone: '+91 80 4040 0000',
        gstin: '29AABCA9876C1Z1',
        address: 'Bagmane World Technology Center, Outer Ring Road, Mahadevapura, Bengaluru, Karnataka - 560048',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560048',
        category: 'CLOUD',
        status: 'ACTIVE',
        notes: 'Cloud hosting, compute clusters, CDN & cloud database infrastructure',
      },
      {
        id: 'ven_google_cloud_03',
        name: 'Google Cloud India Pvt Ltd',
        contactPerson: 'Enterprise Billing & Workspace',
        email: 'gsuite-billing-in@google.com',
        phone: '+91 124 451 2900',
        gstin: '06AAACG8466J1ZQ',
        address: 'Unitech Signature Tower, Sector 30, Gurugram, Haryana - 122001',
        city: 'Gurugram',
        state: 'Haryana',
        pincode: '122001',
        category: 'SOFTWARE',
        status: 'ACTIVE',
        notes: 'Google Workspace business suite, Gemini AI APIs & cloud infrastructure',
      },
      {
        id: 'ven_razorpay_04',
        name: 'Razorpay Software Private Limited',
        contactPerson: 'Payment Gateway Partner Desk',
        email: 'procurement@razorpay.com',
        phone: '+91 80 6828 3838',
        gstin: '29AABCR8007F1Z6',
        address: 'SJR Cyber, 1st Floor, 22 Laskar-Hosur Road, Adugodi, Bengaluru, Karnataka - 560030',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560030',
        category: 'FINTECH',
        status: 'ACTIVE',
        notes: 'Payment gateway API, payment links and merchant settlement services',
      },
    ];

    for (const v of seedVendors) {
      const existingVendor = await prisma.vendor.findFirst({
        where: { OR: [{ id: v.id }, { name: v.name }] },
      });
      if (!existingVendor) {
        await prisma.vendor.create({ data: v });
      }
    }

    // -------------------------------------------------------------
    // Seed Reference Sample Purchase Order (CK-PO-2025-001)
    // Matches the visual reference mockup exactly
    // -------------------------------------------------------------
    const existingRefPO = await prisma.purchaseOrder.findUnique({
      where: { poNumber: 'CK-PO-2025-001' },
    });

    if (!existingRefPO) {
      const sampleItems = [
        {
          srNo: 1,
          description: 'Web Development Services',
          deliverables: [
            '(Website Design & Development)',
            '- UI/UX Design',
            '- Frontend & Backend Development',
            '- Testing & Deployment',
          ],
          hsn: '998365',
          qty: 1,
          unit: 'NOS',
          unitPrice: 50000,
          discount: 0,
          taxableAmount: 50000,
          gstRate: 18,
          cgstRate: 0,
          cgstAmount: 0,
          sgstRate: 0,
          sgstAmount: 0,
          igstRate: 18,
          igstAmount: 9000,
          totalAmount: 59000,
        },
        {
          srNo: 2,
          description: 'Domain Registration',
          deliverables: ['(1 Year)'],
          hsn: '998313',
          qty: 1,
          unit: 'NOS',
          unitPrice: 1200,
          discount: 0,
          taxableAmount: 1200,
          gstRate: 18,
          cgstRate: 0,
          cgstAmount: 0,
          sgstRate: 0,
          sgstAmount: 0,
          igstRate: 18,
          igstAmount: 216,
          totalAmount: 1416,
        },
        {
          srNo: 3,
          description: 'Hosting Setup & Configuration',
          deliverables: ['(1 Year)'],
          hsn: '998313',
          qty: 1,
          unit: 'NOS',
          unitPrice: 3000,
          discount: 0,
          taxableAmount: 3000,
          gstRate: 18,
          cgstRate: 0,
          cgstAmount: 0,
          sgstRate: 0,
          sgstAmount: 0,
          igstRate: 18,
          igstAmount: 540,
          totalAmount: 3540,
        },
      ];

      await prisma.purchaseOrder.create({
        data: {
          poNumber: 'CK-PO-2025-001',
          orderDate: '10-10-2025',
          expectedDeliveryDate: '15-10-2025',
          paymentTerms: 'Net 15 Days',
          poValidity: '30 Days',
          projectRefNo: 'PRJ-CK-2025-08',
          deliveryTerms: 'As per agreed schedule',
          modeOfTransport: 'By Courier / Transport',
          remarks: 'Please confirm the order and share the tracking details.',
          status: 'ISSUED',
          vendorId: 'ven_abc_tech_01',
          vendorName: 'ABC Technologies Pvt. Ltd.',
          vendorAddress: '123 Business Park, Sector 62,\nNoida, Uttar Pradesh - 201309\nIndia',
          vendorGstin: '09ABCDE1234F1Z5',
          vendorEmail: 'sales@abctech.in',
          vendorPhone: '+91-9876543210',
          buyerName: 'CODEKAPS DIGITAL INNOVATIONS PVT. LTD.',
          buyerAddress: 'A-12, Sector 4, Noida, Uttar Pradesh – 201301\nIndia',
          buyerGstin: '03AAMCC6345B1Z0',
          buyerPhone: '7528835379',
          buyerEmail: 'info@codekap.in',
          itemsJson: JSON.stringify(sampleItems),
          isInterState: true,
          subtotal: 54200,
          totalDiscount: 0,
          taxableAmount: 54200,
          cgstTotal: 0,
          sgstTotal: 0,
          igstTotal: 9756,
          grandTotal: 63956,
          amountInWords: 'Sixty Three Thousand Nine Hundred Fifty Six Rupees Only',
          showBankDetails: true,
          terms: `1. Payment Terms: Net 15 Days from the date of invoice.
2. Delivery Timeline: As per agreed schedule mentioned above.
3. Scope of Work: As per the agreed quotation / project details.
4. GST: Currently unregistered for GST. No GST is charged on this purchase order.
5. Warranty: As per vendor terms and conditions.
6. Validity: This PO is valid for 30 days from the date of issue.`,
          signatoryName: 'Authorized Signatory',
          signatoryCompany: 'CODEKAPS DIGITAL INNOVATIONS PRIVATE LIMITED',
          signatureUrl: '/images/aman-signature.png',
          createdById: 'usr_aman',
          createdByName: 'Aman Sir',
        },
      });
    }

    isSeeded = true;
  } catch (err) {
    console.warn('[Seed Data Warning]:', err);
  } finally {
    seedPromise = null;
  }
})();

  return seedPromise;
}
