import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateStoreSettingsDto } from './update-store-settings.dto';

const PUBLIC_FIELDS = { id: true, storeName: true, tagline: true, description: true, supportEmail: true, supportPhone: true, logoUrl: true, announcement: true, bankName: true, bankAccountName: true, bankAccountNumber: true, bankTransferInstructions: true, updatedAt: true } as const;
const ADMIN_FIELDS = { ...PUBLIC_FIELDS, platformCommissionPercent: true } as const;

@Injectable()
export class StoreSettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async getPublic() {
    const settings = await this.prisma.storeSettings.findUnique({ where: { id: 'default' }, select: PUBLIC_FIELDS });
    return settings ?? { id: 'default', storeName: 'NexaMarket', tagline: 'Discover products from independent sellers', description: null, supportEmail: null, supportPhone: null, logoUrl: null, announcement: null, bankName: null, bankAccountName: null, bankAccountNumber: null, bankTransferInstructions: null, updatedAt: null };
  }

  async getAdmin() {
    const settings = await this.prisma.storeSettings.findUnique({ where: { id: 'default' }, select: ADMIN_FIELDS });
    return settings ?? { ...(await this.getPublic()), platformCommissionPercent: null };
  }


  async getAdminLaunchReadiness() {
    const now = new Date();
    const [settings, approvedVendors, pendingVendors, activeProducts, shippingRates, totalOrders, unreconciledPayments, adminMfa] = await this.prisma.$transaction([
      this.prisma.storeSettings.findUnique({
        where: { id: 'default' },
        select: {
          storeName: true,
          supportEmail: true,
          supportPhone: true,
          bankName: true,
          bankAccountName: true,
          bankAccountNumber: true,
          platformCommissionPercent: true,
        },
      }),
      this.prisma.vendor.count({ where: { status: 'APPROVED' } }),
      this.prisma.vendor.count({ where: { status: 'PENDING' } }),
      this.prisma.product.count({
        where: {
          status: 'ACTIVE',
          vendor: { status: 'APPROVED' },
          OR: [{ publishAt: null }, { publishAt: { lte: now } }],
        },
      }),
      this.prisma.shippingRate.findMany({
        where: { isActive: true, currency: 'NGN' },
        orderBy: [{ country: 'asc' }, { state: 'asc' }, { city: 'asc' }],
        select: { country: true, state: true, city: true },
      }),
      this.prisma.order.count(),
      this.prisma.payment.count({
        where: {
          status: 'SUCCESS',
          order: { is: { status: { notIn: ['CANCELLED', 'REFUNDED'] }, vendorOrders: { some: {} } } },
          ledgerEntries: { none: {} },
        },
      }),
      this.prisma.$queryRaw<Array<{ total_admins: bigint; enrolled_admins: bigint }>>`SELECT COUNT(*)::bigint AS total_admins, COUNT(*) FILTER (WHERE f.enabled_at IS NOT NULL)::bigint AS enrolled_admins FROM "User" u LEFT JOIN admin_mfa_factors f ON f.user_id = u.id WHERE u.role = 'ADMIN' AND u."isActive" = TRUE`,
    ]);

    const paystackMode = (process.env.PAYSTACK_MODE || 'test').trim().toLowerCase();
    const paystackKey = process.env.PAYSTACK_SECRET_KEY || '';
    const paystackTestConfigured = paystackMode === 'test' && paystackKey.startsWith('sk_test_');
    const paystackLiveConfigured = paystackMode === 'live' && paystackKey.startsWith('sk_live_');
    const paystackConfigured = paystackTestConfigured || paystackLiveConfigured;
    const bankTransferConfigured = Boolean(settings?.bankName && settings.bankAccountName && settings.bankAccountNumber);
    const commissionConfigured = settings?.platformCommissionPercent !== null && settings?.platformCommissionPercent !== undefined;
    const supportContactConfigured = Boolean(settings?.supportEmail || settings?.supportPhone);
    const activeAdminCount = Number(adminMfa[0]?.total_admins ?? 0);
    const mfaEnrolledAdminCount = Number(adminMfa[0]?.enrolled_admins ?? 0);
    const configuredMfaKey = process.env.ADMIN_MFA_ENCRYPTION_KEY || '';
    const mfaEncryptionKeyConfigured = /^[a-f0-9]{64}$/i.test(configuredMfaKey) || Buffer.from(configuredMfaKey, 'base64').length === 32;
    const adminMfaConfigured = activeAdminCount > 0 && mfaEnrolledAdminCount === activeAdminCount && mfaEncryptionKeyConfigured;
    const unique = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b));
    const countries = unique(shippingRates.map(rate => rate.country));
    const states = unique(shippingRates.map(rate => `${rate.state}, ${rate.country}`));
    const checks = [
      {
        id: 'admin-mfa',
        label: 'Administrator multi-factor authentication',
        status: adminMfaConfigured ? 'ready' : 'blocker',
        detail: adminMfaConfigured ? 'All ' + activeAdminCount + ' active administrator account(s) have enrolled MFA and the encryption key is configured.' : activeAdminCount === 0 ? 'No active administrator account is available for protected marketplace operations.' : mfaEnrolledAdminCount + ' of ' + activeAdminCount + ' active administrator account(s) have enrolled MFA; the MFA encryption key ' + (mfaEncryptionKeyConfigured ? 'is configured' : 'is not configured') + '.',
        action: adminMfaConfigured ? null : 'Configure ADMIN_MFA_ENCRYPTION_KEY and complete authenticator enrollment for every active administrator before enabling live-money operations.',
      },
      {
        id: 'approved-vendors',
        label: 'Approved sellers',
        status: approvedVendors > 0 ? 'ready' : 'blocker',
        detail: `${approvedVendors} approved seller account(s); ${pendingVendors} application(s) awaiting review.`,
        action: approvedVendors > 0 ? null : 'Approve at least one qualified seller.',
      },
      {
        id: 'active-products',
        label: 'Published product catalogue',
        status: activeProducts > 0 ? 'ready' : 'blocker',
        detail: `${activeProducts} active, published product(s) from approved sellers.`,
        action: activeProducts > 0 ? null : 'Ask approved sellers to publish compliant products.',
      },
      {
        id: 'delivery-coverage',
        label: 'Delivery coverage',
        status: shippingRates.length > 0 ? 'ready' : 'blocker',
        detail: `${shippingRates.length} active rate(s) across ${states.length} state/region(s) and ${countries.length} country/countries.`,
        action: shippingRates.length > 0 ? null : 'Configure at least one active shipping rate before accepting orders.',
      },
      {
        id: 'paystack-live',
        label: 'Paystack card processing',
        status: paystackLiveConfigured ? 'ready' : 'attention',
        detail: paystackLiveConfigured
          ? 'Paystack live mode is explicitly enabled; the secret itself is never returned.'
          : paystackTestConfigured
            ? 'Paystack test mode is configured for sandbox verification. Live payment processing is not enabled.'
            : 'Paystack credentials are not configured for the selected mode. Card checkout is unavailable.',
        action: paystackLiveConfigured ? null : paystackTestConfigured
          ? 'Keep test mode for sandbox validation. Enable live mode only when business settings and launch checks are complete.'
          : 'Configure PAYSTACK_MODE=test and a matching sk_test_ key for sandbox validation; do not use a live key for testing.',
      },
      {
        id: 'bank-transfer',
        label: 'Bank transfer instructions',
        status: bankTransferConfigured ? 'ready' : 'attention',
        detail: bankTransferConfigured ? 'Bank transfer details are configured.' : 'Bank transfer is unavailable until complete bank details are configured.',
        action: bankTransferConfigured ? null : 'Complete the bank transfer settings if this payment method is required.',
      },
      {
        id: 'commission-policy',
        label: 'Marketplace commission policy',
        status: commissionConfigured ? 'ready' : 'blocker',
        detail: commissionConfigured ? `Commission is configured at ${Number(settings!.platformCommissionPercent).toFixed(2)}%.` : 'No commission percentage is configured. The marketplace commission remains unset.',
        action: commissionConfigured ? null : 'Set the intended commission percentage before accepting any new marketplace orders or settling payments; do not assume a default rate.',
      },
      {
        id: 'settlement-ledger',
        label: 'Successful payment settlement ledger',
        status: unreconciledPayments > 0 ? 'blocker' : 'ready',
        detail: unreconciledPayments > 0 ? `${unreconciledPayments} successful payment(s) have no seller-ledger entries.` : 'All successful payments with active seller orders have seller-ledger entries.',
        action: unreconciledPayments > 0 ? 'Configure the commission policy, then use Payment Operations → Successful payments missing seller entries to post the missing idempotent ledger entries.' : null,
      },
      {
        id: 'support-contact',
        label: 'Customer support contact',
        status: supportContactConfigured ? 'ready' : 'attention',
        detail: supportContactConfigured ? 'At least one customer support contact is configured.' : 'No public support email or phone number is configured.',
        action: supportContactConfigured ? null : 'Add a monitored support email or phone number in Store Settings.',
      },
    ];
    const blockerChecks = checks.filter(check => check.status === 'blocker').length;
    const attentionChecks = checks.filter(check => check.status === 'attention').length;
    const readyChecks = checks.filter(check => check.status === 'ready').length;
    return {
      checkedAt: now,
      storeName: settings?.storeName || 'NexaMarket',
      overallStatus: blockerChecks > 0 ? 'blocked' : attentionChecks > 0 ? 'attention' : 'ready',
      summary: { readyChecks, attentionChecks, blockerChecks, totalChecks: checks.length },
      supply: { approvedVendors, pendingVendors, activeProducts, totalOrders },
      delivery: { activeRates: shippingRates.length, countries, states },
      payments: {
        paystackMode: paystackConfigured ? paystackMode : 'not_configured',
        paystackTestConfigured,
        paystackLiveConfigured,
        bankTransferConfigured,
        cashOnDeliveryAvailable: commissionConfigured,
        availableMethods: [
          ...(commissionConfigured && paystackConfigured ? ['PAYSTACK'] : []),
          ...(commissionConfigured && bankTransferConfigured ? ['BANK_TRANSFER'] : []),
          ...(commissionConfigured ? ['CASH_ON_DELIVERY'] : []),
        ],
      },
      commission: {
        configured: commissionConfigured,
        percentage: commissionConfigured ? Number(settings!.platformCommissionPercent) : null,
      },
      supportContactConfigured,
      checks,
    };
  }

  async update(adminId: string, dto: UpdateStoreSettingsDto) {
    const clean = Object.fromEntries(Object.entries(dto).map(([key, value]) => [key, typeof value === 'string' ? (value.trim() || null) : value]));
    const settings = await this.prisma.storeSettings.upsert({
      where: { id: 'default' },
      create: { id: 'default', storeName: dto.storeName.trim(), tagline: dto.tagline.trim(), description: clean.description as string | null, supportEmail: clean.supportEmail as string | null, supportPhone: clean.supportPhone as string | null, logoUrl: clean.logoUrl as string | null, announcement: clean.announcement as string | null, bankName: clean.bankName as string | null, bankAccountName: clean.bankAccountName as string | null, bankAccountNumber: clean.bankAccountNumber as string | null, bankTransferInstructions: clean.bankTransferInstructions as string | null, platformCommissionPercent: dto.platformCommissionPercent ?? null, updatedById: adminId },
      update: { ...clean, storeName: dto.storeName.trim(), tagline: dto.tagline.trim(), updatedById: adminId },
      select: ADMIN_FIELDS,
    });
    return settings;
  }
}
