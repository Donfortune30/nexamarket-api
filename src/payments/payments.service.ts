import { BadGatewayException, BadRequestException, ConflictException, Injectable, NotFoundException, Optional, UnauthorizedException } from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { PaymentMethod, PaymentStatus, OrderStatus, UserRole, RefundStatus, Prisma, VendorOrderStatus, VendorLedgerEntryType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { notifyBackInStockSubscribers } from '../products/back-in-stock.util';
import { NexaWebhookDeliveryService } from '../marketplace-plugins/nexa-webhook-delivery.service';

type PaystackResponse<T> = { status: boolean; message: string; data: T };
@Injectable()
export class PaymentsService {
  constructor(private readonly prisma: PrismaService, @Optional() private readonly webhooks?: NexaWebhookDeliveryService) {}

  /**
   * Paystack can accept cards issued outside Nigeria once the merchant's
   * Paystack account has been approved for international payments. NexaMarket
   * cannot query that merchant-level approval, so this endpoint deliberately
   * reports it as an administrator action rather than claiming it is enabled.
   */
  internationalCardReadiness() {
    return {
      provider: 'PAYSTACK',
      checkoutCurrency: 'NGN',
      supportedMerchantCurrencies: ['NGN', 'USD'],
      defaultSettlementCurrency: 'NGN',
      usdSettlement: {
        status: 'NOT_VERIFIED',
        requires: 'A Nigeria-based merchant must have an approved USD domiciliary account. Paystack currently specifies a Zenith Bank USD domiciliary account for USD payouts.',
        adminAction: 'If USD settlement is required, confirm the USD account is added and approved in Paystack Dashboard → Settings → Accounts. Do not change NexaMarket order currency until USD charging, payout and ledger reconciliation are separately enabled and tested.',
      },
      supportedInternationalCardNetworks: ['Visa', 'Mastercard', 'Verve'],
      customerCurrencyConversion: 'For NGN orders, the card issuer converts the NGN charge into the cardholder currency. USD merchant settlement is separate and does not automatically make NexaMarket orders USD-priced.',
      merchantApprovalRequired: true,
      merchantApprovalCanBeVerifiedByApi: false,
      adminAction: 'In the Paystack Dashboard, open Settings → Preferences and confirm “Accept international payments” is enabled. If it is not enabled, submit the international payments request after completing business activation and compliance.',
      customerNotice: 'International Visa, Mastercard and Verve cards can be used when NexaMarket’s Paystack account has international payments enabled. Your bank may apply its own exchange rate and foreign-currency fees.',
      checkedAt: new Date().toISOString(),
    };
  }

  /**
   * Merchant eligibility is deliberately distinct from customer country.
   * These integrations stay unavailable until the merchant has a supported
   * provider account and NexaMarket ships a verified payment adapter.
   */
  gatewayEligibility() {
    const merchantCountry = String(process.env.NEXAMARKET_MERCHANT_COUNTRY || 'NG').trim().toUpperCase();
    const stripeAccountCountry = String(process.env.STRIPE_ACCOUNT_COUNTRY || '').trim().toUpperCase() || null;
    const paypalAccountCountry = String(process.env.PAYPAL_ACCOUNT_COUNTRY || '').trim().toUpperCase() || null;
    const nigeriaMerchant = merchantCountry === 'NG';
    return {
      merchantCountry,
      gateways: {
        stripe: {
          provider: 'STRIPE',
          status: 'ADAPTER_NOT_READY',
          canEnable: false,
          accountCountry: stripeAccountCountry,
          merchantEligibility: nigeriaMerchant
            ? 'A Nigerian business cannot assume direct Stripe account access from the Extended Network listing. A qualifying Stripe-supported-country business entity, tax ID, physical address, phone, identity verification and bank account are required for an account opened abroad.'
            : 'Confirm the merchant entity and settlement account are eligible in the Stripe Dashboard.',
          nextAction: 'Do not enter Stripe credentials yet. Confirm the legal merchant account country and payout bank eligibility first.',
          documentationUrl: 'https://stripe.com/global',
          requirementsUrl: 'https://support.stripe.com/questions/requirements-to-open-a-stripe-account-in-another-country',
        },
        paypal: {
          provider: 'PAYPAL',
          status: nigeriaMerchant ? 'COUNTRY_RESTRICTED' : 'ADAPTER_NOT_READY',
          canEnable: false,
          accountCountry: paypalAccountCountry,
          merchantEligibility: nigeriaMerchant
            ? 'PayPal lists Nigeria as send-only for platform seller receiving integrations. Paga account linking does not enable PayPal Checkout for Nigerian PayPal accounts.'
            : 'Confirm PayPal Business account receiving and platform checkout eligibility for the merchant country.',
          nextAction: nigeriaMerchant
            ? 'Keep PayPal hidden at checkout for the Nigerian merchant account. Reassess when PayPal officially enables Nigerian merchant Checkout or a supported merchant entity is established.'
            : 'Do not enter PayPal credentials until merchant receiving eligibility is confirmed.',
          documentationUrl: 'https://developer.paypal.com/platforms/seller-onboarding/',
          countryHelpUrl: 'https://help.paga.com/support/solutions/articles/35000307330-does-paypal-checkout-work-if-i-link-my-paypal-account-to-paga-',
        },
      },
      activeInternationalCardRoute: 'PAYSTACK',
      note: 'Foreign customers can continue paying with eligible international cards through Paystack once merchant international payments are enabled. Stripe and PayPal are not exposed as live checkout methods until their adapters and merchant eligibility are verified.',
      checkedAt: new Date().toISOString(),
    };
  }

  private get secret() {
    const key = process.env.PAYSTACK_SECRET_KEY;
    const mode = (process.env.PAYSTACK_MODE || 'test').trim().toLowerCase();
    if (mode !== 'test' && mode !== 'live') {
      throw new BadGatewayException('PAYSTACK_MODE must be explicitly set to test or live.');
    }
    const requiredPrefix = mode === 'live' ? 'sk_live_' : 'sk_test_';
    if (!key || !key.startsWith(requiredPrefix)) {
      throw new BadGatewayException(`Paystack ${mode} mode requires a matching ${requiredPrefix} secret key.`);
    }
    return key;
  }

  private paystackAuthorizationUrl(value?: string) {
    if (typeof value !== 'string' || !value) return null;
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:' || (url.hostname !== 'paystack.co' && !url.hostname.endsWith('.paystack.co'))) return null;
      return url.toString();
    } catch {
      return null;
    }
  }

  private async paystack<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetch(`https://api.paystack.co${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${this.secret}`, 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    });
    const payload = await response.json() as PaystackResponse<T>;
    if (!response.ok || !payload.status) throw new BadGatewayException(payload.message || 'Payment provider request failed.');
    return payload.data;
  }

  async listPayWithBankBanks() {
    const response = await this.paystack<Array<{ name: string; code: string; active?: boolean }>>('/bank?pay_with_bank=true');
    return response.filter(bank => bank && typeof bank.name === 'string' && typeof bank.code === 'string' && bank.active !== false).map(bank => ({ name: bank.name, code: bank.code }));
  }

  async initialize(customerId: string, orderId: string, requestedChannel: string = 'card', bankDetails?: { bankCode?: string; accountNumber?: string; phone?: string; token?: string }) {
    const channel = typeof requestedChannel === 'string' ? requestedChannel.trim().toLowerCase() : '';
    if (!['card', 'bank_transfer', 'ussd', 'pay_with_bank'].includes(channel)) {
      throw new BadRequestException('Choose card, bank transfer, USSD, or Pay with Bank.');
    }
    let payWithBankPayload: Record<string, string> | undefined;
    if (channel === 'pay_with_bank') {
      const bankCode = typeof bankDetails?.bankCode === 'string' ? bankDetails.bankCode.trim() : '';
      if (!/^\d{2,8}$/.test(bankCode)) throw new BadRequestException('Select a valid supported bank.');
      if (bankCode === '50211') {
        const phone = typeof bankDetails?.phone === 'string' ? bankDetails.phone.trim().replace(/[\s-]/g, '') : '';
        const token = typeof bankDetails?.token === 'string' ? bankDetails.token.trim() : '';
        if (!/^\+?234\d{10}$/.test(phone) || !/^\d{6}$/.test(token)) throw new BadRequestException('Enter the phone number and 6-digit Kuda app token.');
        payWithBankPayload = { code: bankCode, phone, token };
      } else {
        const accountNumber = typeof bankDetails?.accountNumber === 'string' ? bankDetails.accountNumber.replace(/\s/g, '') : '';
        if (!/^\d{10}$/.test(accountNumber)) throw new BadRequestException('Enter a valid 10-digit bank account number.');
        payWithBankPayload = { code: bankCode, account_number: accountNumber };
      }
    }
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customerId },
      include: { customer: { select: { email: true, firstName: true, lastName: true } }, payment: true },
    });
    if (!order) throw new NotFoundException('Order not found.');
    if (order.status !== OrderStatus.PENDING && order.status !== OrderStatus.PAID) throw new ConflictException('This order is not eligible for payment.');
    if (order.currency !== 'NGN') throw new ConflictException('Paystack checkout currently supports NGN orders only.');
    if (order.payment?.status === PaymentStatus.SUCCESS) throw new ConflictException('This order has already been paid.');
    if (order.payment && order.payment.provider !== PaymentMethod.PAYSTACK) throw new ConflictException('This order uses a manual payment method and cannot be paid through Paystack.');
    const amountKobo = Math.round(Number(order.total) * 100);
    if (!Number.isSafeInteger(amountKobo) || amountKobo < 100) throw new ConflictException('Order amount is invalid for Paystack.');
    // Reconcile the latest attempt before allowing another charge. Only a
    // provider-confirmed terminal failure permits retry; pending/unknown stays locked.
    if (order.payment?.providerRef) {
      if (order.payment.status === PaymentStatus.INITIATED || order.payment.status === PaymentStatus.PENDING) {
        let verified: { status: string; reference: string; amount: number; currency: string; metadata?: { orderId?: string } };
        try {
          verified = await this.paystack<{ status: string; reference: string; amount: number; currency: string; metadata?: { orderId?: string } }>('/transaction/verify/' + encodeURIComponent(order.payment.providerRef));
        } catch {
          throw new ConflictException('A previous payment attempt is still being reconciled. Please do not start another payment; contact support if this persists.');
        }
        if (verified.status === 'success') {
          await this.reconcile(order.payment.providerRef);
          throw new ConflictException('This order has already been paid.');
        }
        if (verified.status === 'failed' || verified.status === 'abandoned') {
          await this.prisma.paymentAttempt.updateMany({
            where: { providerRef: order.payment.providerRef, paymentId: order.payment.id, status: { in: [PaymentStatus.INITIATED, PaymentStatus.PENDING] } },
            data: { status: PaymentStatus.FAILED },
          });
          await this.prisma.payment.updateMany({
            where: { id: order.payment.id, providerRef: order.payment.providerRef, status: { in: [PaymentStatus.INITIATED, PaymentStatus.PENDING] } },
            data: { status: PaymentStatus.FAILED },
          });
          order.payment.status = PaymentStatus.FAILED;
        } else {
          throw new ConflictException('A previous payment attempt is still pending. Complete or reconcile it before starting another attempt.');
        }
      }
      if (order.payment.status !== PaymentStatus.FAILED) {
        throw new ConflictException('A payment attempt already exists for this order and must be reconciled before another attempt can be started.');
      }
    }

    if (order.payment?.status === PaymentStatus.FAILED) {
      const unresolvedAttempts = await this.prisma.paymentAttempt.count({
        where: { paymentId: order.payment.id, status: { in: [PaymentStatus.INITIATED, PaymentStatus.PENDING] } },
      });
      if (unresolvedAttempts > 0) {
        throw new ConflictException('An earlier payment attempt is still awaiting provider confirmation. Reconcile it before starting another payment.');
      }
    }

    const commissionPolicy = await this.prisma.storeSettings.findUnique({
      where: { id: 'default' },
      select: { platformCommissionPercent: true },
    });
    const commissionRate = commissionPolicy?.platformCommissionPercent == null
      ? Number.NaN
      : Number(commissionPolicy.platformCommissionPercent);
    if (!Number.isFinite(commissionRate) || commissionRate < 0 || commissionRate > 100) {
      throw new ConflictException('Paystack checkout is unavailable until the marketplace commission policy is configured.');
    }

    const reference = `NXM-${Date.now()}-${randomBytes(8).toString('hex')}`;
    const reserved = await this.prisma.$transaction(async tx => {
      const changed = await tx.payment.updateMany({
        where: {
          orderId,
          provider: PaymentMethod.PAYSTACK,
          order: { is: { customerId, status: OrderStatus.PENDING } },
          OR: [
            { providerRef: null, status: { in: [PaymentStatus.INITIATED, PaymentStatus.PENDING] } },
            { providerRef: { not: null }, status: PaymentStatus.FAILED },
          ],
        },
        data: { providerRef: reference, status: PaymentStatus.INITIATED, providerChannel: channel, providerData: Prisma.DbNull },
      });
      if (changed.count !== 1) throw new ConflictException('A payment attempt was started concurrently. Refresh the order and check its payment status.');
      const current = await tx.payment.findUniqueOrThrow({ where: { orderId } });
      await tx.paymentAttempt.create({
        data: {
          paymentId: current.id,
          providerRef: reference,
          providerChannel: channel,
          status: PaymentStatus.INITIATED,
          amount: current.amount,
          currency: current.currency,
        },
      });
      return current;
    });
    const payment = reserved;
    const metadata = { orderId: order.id, orderNumber: order.orderNumber, paymentId: payment.id };
    let result: {
      reference: string;
      status?: string;
      access_code?: string;
      display_text?: string;
      ussd_code?: string;
      account_name?: string;
      account_number?: string;
      bank?: { name?: string };
      account_expires_at?: string;
      url?: string;
    };
    if (channel === 'card') {
      const callback = process.env.PAYSTACK_CALLBACK_URL || 'https://nexamarket-web.onrender.com/payment/callback';
      // Card entry remains inside Paystack's compliant hosted surface. NexaMarket
      // never receives or stores PAN, CVV, PIN, or OTP values.
      result = await this.paystack<typeof result>('/transaction/initialize', {
        method: 'POST',
        body: JSON.stringify({
          email: order.customer.email,
          amount: String(amountKobo),
          currency: 'NGN',
          reference,
          callback_url: callback,
          channels: ['card'],
          metadata,
        }),
      });
    } else {
      if (channel === 'pay_with_bank') {
        result = await this.paystack<typeof result>('/charge', { method: 'POST', body: JSON.stringify({ email: order.customer.email, amount: String(amountKobo), currency: 'NGN', reference, metadata, bank: payWithBankPayload }) });
      } else {
      const chargeBody = {
        email: order.customer.email,
        amount: String(amountKobo),
        currency: 'NGN',
        reference,
        metadata,
        ...(channel === 'bank_transfer'
          ? { bank_transfer: { account_expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString() } }
          : { ussd: { type: '737' } }),
      };
      // Channel-specific Charge API responses are rendered by NexaMarket.
      // A timeout leaves the reference reserved for later reconciliation.
      result = await this.paystack<typeof result>('/charge', {
        method: 'POST',
        body: JSON.stringify(chargeBody),
      });
      }
    }
    if (result.reference !== reference) {
      throw new ConflictException('Payment provider returned a different transaction reference. Contact marketplace support.');
    }
    const providerData = channel === 'bank_transfer'
      ? {
          displayText: result.display_text || 'Transfer the exact amount to the temporary account below.',
          accountName: result.account_name || null,
          accountNumber: result.account_number || null,
          bankName: result.bank?.name || null,
          expiresAt: result.account_expires_at || null,
        }
      : channel === 'ussd'
        ? { displayText: result.display_text || 'Complete the payment using your bank USSD code.', ussdCode: result.ussd_code || null }
        : channel === 'pay_with_bank'
          ? { displayText: result.display_text || 'Complete the bank authorization steps shown below.', nextAction: result.status || 'pending', url: this.paystackAuthorizationUrl(result.url) }
          : null;
    const terminalFailure = result.status === 'failed' || result.status === 'timeout';
    const activated = await this.prisma.$transaction(async tx => {
      const changed = await tx.payment.updateMany({
        where: { id: payment.id, providerRef: reference, status: PaymentStatus.INITIATED },
        data: {
          status: terminalFailure ? PaymentStatus.FAILED : PaymentStatus.PENDING,
          providerChannel: channel,
          ...(providerData ? { providerData } : {}),
        },
      });
      if (changed.count !== 1) return 0;
      await tx.paymentAttempt.updateMany({
        where: { paymentId: payment.id, providerRef: reference, status: PaymentStatus.INITIATED },
        data: { status: terminalFailure ? PaymentStatus.FAILED : PaymentStatus.PENDING, ...(providerData ? { providerData } : {}) },
      });
      return 1;
    });
    if (activated !== 1) {
      const current = await this.prisma.payment.findUnique({ where: { id: payment.id } });
      if (current?.status === PaymentStatus.SUCCESS) throw new ConflictException('This order has already been paid.');
      throw new ConflictException('Payment status changed while checkout was starting. Refresh the order before continuing.');
    }
    if (result.status === 'success') await this.reconcile(reference);
    return {
      method: channel,
      status: terminalFailure ? 'failed' : result.status || 'pending',
      reference,
      ...(channel === 'card' ? { accessCode: result.access_code } : {}),
      ...(providerData ? { instructions: providerData } : {}),
    };
  }


  async submitPayWithBankAction(customerId: string, orderId: string, input: { action?: string; value?: string; address?: string; city?: string; state?: string; zipCode?: string }) {
    const action = typeof input?.action === 'string' ? input.action.trim().toLowerCase() : '';
    if (!['otp', 'phone', 'birthday', 'address'].includes(action)) throw new BadRequestException('Unsupported bank authorization step.');
    const value = typeof input.value === 'string' ? input.value.trim() : '';
    let payload: Record<string, string>;
    if (action === 'otp') {
      if (!/^\d{4,8}$/.test(value)) throw new BadRequestException('Enter the verification code sent by your bank.');
      payload = { otp: value, reference: '' };
    } else if (action === 'phone') {
      const phone = value.replace(/[\s()-]/g, '');
      if (!/^\+?\d{10,15}$/.test(phone)) throw new BadRequestException('Enter a valid phone number.');
      payload = { phone, reference: '' };
    } else if (action === 'birthday') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) {
        throw new BadRequestException('Enter a valid date of birth.');
      }
      payload = { birthday: value, reference: '' };
    } else {
      const address = typeof input.address === 'string' ? input.address.trim() : '';
      const city = typeof input.city === 'string' ? input.city.trim() : '';
      const state = typeof input.state === 'string' ? input.state.trim() : '';
      const zipCode = typeof input.zipCode === 'string' ? input.zipCode.trim() : '';
      if (address.length < 3 || address.length > 200 || city.length < 2 || city.length > 100 || state.length < 2 || state.length > 100 || zipCode.length > 20) {
        throw new BadRequestException('Enter a valid billing address, city, state, and postal code.');
      }
      payload = { address, city, state, zip_code: zipCode, reference: '' };
    }
    const payment = await this.prisma.payment.findFirst({
      where: { orderId, provider: PaymentMethod.PAYSTACK, providerChannel: 'pay_with_bank', status: { in: [PaymentStatus.INITIATED, PaymentStatus.PENDING] }, order: { customerId, status: OrderStatus.PENDING } },
      select: { id: true, providerRef: true, providerData: true },
    });
    if (!payment?.providerRef) throw new NotFoundException('Pending Pay with Bank payment not found.');
    payload.reference = payment.providerRef;
    const result = await this.paystack<{ reference: string; status?: string; display_text?: string; url?: string }>('/charge/submit_' + action, {
      method: 'POST', body: JSON.stringify(payload),
    });
    if (result.reference !== payment.providerRef) throw new ConflictException('Payment provider returned a different transaction reference.');
    const currentData = payment.providerData && typeof payment.providerData === 'object' && !Array.isArray(payment.providerData) ? payment.providerData as Prisma.InputJsonObject : {};
    const terminalFailure = result.status === 'failed' || result.status === 'timeout';
    await this.prisma.payment.updateMany({
      where: { id: payment.id, providerRef: payment.providerRef, status: { in: [PaymentStatus.INITIATED, PaymentStatus.PENDING] } },
      data: {
        status: terminalFailure ? PaymentStatus.FAILED : PaymentStatus.PENDING,
        providerData: { ...currentData, nextAction: result.status || 'pending', displayText: result.display_text || 'Your bank authorization is being processed.', url: this.paystackAuthorizationUrl(result.url) || currentData.url || null },
      },
    });
    await this.prisma.paymentAttempt.updateMany({
      where: { paymentId: payment.id, providerRef: payment.providerRef, status: { in: [PaymentStatus.INITIATED, PaymentStatus.PENDING] } },
      data: { status: terminalFailure ? PaymentStatus.FAILED : PaymentStatus.PENDING, providerData: { ...currentData, nextAction: result.status || 'pending', displayText: result.display_text || 'Your bank authorization is being processed.', url: this.paystackAuthorizationUrl(result.url) || currentData.url || null } },
    });
    if (result.status === 'success') await this.reconcile(payment.providerRef);
    return { reference: payment.providerRef, status: terminalFailure ? 'failed' : result.status || 'pending', displayText: result.display_text || (terminalFailure ? 'Your bank could not authorize this payment.' : 'Your bank authorization is being processed.'), url: this.paystackAuthorizationUrl(result.url) || currentData.url || null };
  }

  async submitPayWithBankOtp(customerId: string, orderId: string, otp: string) {
    const cleanOtp = typeof otp === 'string' ? otp.trim() : '';
    if (!/^\d{4,8}$/.test(cleanOtp)) throw new BadRequestException('Enter the verification code sent by your bank.');
    const payment = await this.prisma.payment.findFirst({
      where: { orderId, provider: PaymentMethod.PAYSTACK, providerChannel: 'pay_with_bank', status: { in: [PaymentStatus.INITIATED, PaymentStatus.PENDING] }, order: { customerId, status: OrderStatus.PENDING } },
      select: { id: true, providerRef: true, providerData: true },
    });
    if (!payment?.providerRef) throw new NotFoundException('Pending Pay with Bank payment not found.');
    const result = await this.paystack<{ reference: string; status?: string; display_text?: string }>('/charge/submit_otp', {
      method: 'POST', body: JSON.stringify({ otp: cleanOtp, reference: payment.providerRef }),
    });
    if (result.reference !== payment.providerRef) throw new ConflictException('Payment provider returned a different transaction reference.');
    const currentData = payment.providerData && typeof payment.providerData === 'object' && !Array.isArray(payment.providerData) ? payment.providerData as Prisma.InputJsonObject : {};
    const terminalFailure = result.status === 'failed' || result.status === 'timeout';
    await this.prisma.payment.updateMany({
      where: { id: payment.id, providerRef: payment.providerRef, status: { in: [PaymentStatus.INITIATED, PaymentStatus.PENDING] } },
      data: { status: terminalFailure ? PaymentStatus.FAILED : PaymentStatus.PENDING, providerData: { ...currentData, nextAction: result.status || 'pending', displayText: result.display_text || (terminalFailure ? 'Your bank could not authorize this payment.' : 'Your bank authorization is being processed.') } },
    });
    await this.prisma.paymentAttempt.updateMany({
      where: { paymentId: payment.id, providerRef: payment.providerRef, status: { in: [PaymentStatus.INITIATED, PaymentStatus.PENDING] } },
      data: { status: terminalFailure ? PaymentStatus.FAILED : PaymentStatus.PENDING, providerData: { ...currentData, nextAction: result.status || 'pending', displayText: result.display_text || (terminalFailure ? 'Your bank could not authorize this payment.' : 'Your bank authorization is being processed.') } },
    });
    if (result.status === 'success') await this.reconcile(payment.providerRef);
    return { reference: payment.providerRef, status: terminalFailure ? 'failed' : result.status || 'pending', displayText: result.display_text || (terminalFailure ? 'Your bank could not authorize this payment.' : 'Your bank authorization is being processed.') };
  }

  async submitTransferReference(customerId: string, orderId: string, reference: string) {
    if (typeof reference !== 'string') throw new BadRequestException('Enter a valid bank transfer reference.');
    const clean = reference.trim();
    if (clean.length < 5 || clean.length > 100) throw new ConflictException('Enter a valid bank transfer reference (5–100 characters).');
    const payment = await this.prisma.payment.findFirst({ where: { orderId, provider: PaymentMethod.BANK_TRANSFER, order: { customerId, status: OrderStatus.PENDING } } });
    if (!payment) throw new NotFoundException('Bank transfer order not found.');
    if (payment.status !== PaymentStatus.PENDING) throw new ConflictException('This payment is no longer awaiting transfer verification.');
    const changed = await this.prisma.payment.updateMany({
      where: { id: payment.id, provider: PaymentMethod.BANK_TRANSFER, status: PaymentStatus.PENDING, transferReference: null, order: { is: { customerId, status: OrderStatus.PENDING } } },
      data: { transferReference: clean },
    });
    if (changed.count !== 1) throw new ConflictException('The order or payment changed before the transfer reference could be saved. Refresh and try again.');
    const updated = await this.prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
    return { submitted: true, paymentStatus: updated.status, transferReference: updated.transferReference };
  }

  async listStalePaystackPaymentsForAdmin() {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const payments = await this.prisma.payment.findMany({
      where: {
        provider: PaymentMethod.PAYSTACK,
        status: { in: [PaymentStatus.INITIATED, PaymentStatus.PENDING] },
        providerRef: { not: null },
        createdAt: { lt: cutoff },
        order: { is: { status: OrderStatus.PENDING } },
      },
      orderBy: { createdAt: 'asc' },
      take: 100,
      select: {
        id: true, provider: true, amount: true, currency: true, status: true,
        createdAt: true,
        order: { select: { id: true, orderNumber: true, status: true } },
      },
    });
    return { payments };
  }

  async verifyStalePaystackPaymentForAdmin(adminId: string, paymentId: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      select: {
        id: true, provider: true, providerRef: true, status: true, createdAt: true,
        order: { select: { status: true } },
      },
    });
    if (!payment) throw new NotFoundException('Payment record not found.');
    if (payment.provider !== PaymentMethod.PAYSTACK || !payment.providerRef) {
      throw new ConflictException('Only Paystack payments with a provider reference can be verified.');
    }
    if (payment.status !== PaymentStatus.INITIATED && payment.status !== PaymentStatus.PENDING) {
      throw new ConflictException('Only unresolved Paystack payments can be verified.');
    }
    if (payment.order.status !== OrderStatus.PENDING) {
      throw new ConflictException('Only payments for pending orders can be verified from this workspace.');
    }
    if (payment.createdAt.getTime() > Date.now() - 24 * 60 * 60 * 1000) {
      throw new ConflictException('This payment is not yet eligible for stale-payment verification.');
    }

    const providerResult = await this.reconcile(payment.providerRef, adminId);
    const current = await this.prisma.payment.findUnique({
      where: { id: payment.id },
      select: { status: true, order: { select: { status: true } } },
    });
    if (!current) throw new NotFoundException('Payment record not found after verification.');
    return {
      verified: providerResult.accepted === true,
      providerStatus: providerResult.providerStatus ?? 'unknown',
      paymentStatus: current.status,
      orderStatus: current.order.status,
    };
  }

  async listSettlementReconciliationForAdmin() {
    const [settings, payments] = await Promise.all([
      this.prisma.storeSettings.findUnique({
        where: { id: 'default' },
        select: { platformCommissionPercent: true },
      }),
      this.prisma.payment.findMany({
        where: {
          status: PaymentStatus.SUCCESS,
          order: { is: { status: { notIn: [OrderStatus.CANCELLED, OrderStatus.REFUNDED] }, vendorOrders: { some: {} } } },
          ledgerEntries: { none: {} },
        },
        orderBy: [{ verifiedAt: 'asc' }, { createdAt: 'asc' }],
        take: 100,
        select: {
          id: true, provider: true, providerRef: true, amount: true, currency: true, verifiedAt: true, createdAt: true,
          order: {
            select: {
              id: true, orderNumber: true, status: true,
              vendorOrders: { select: { id: true, subtotal: true, vendor: { select: { name: true } } } },
            },
          },
        },
      }),
    ]);
    const rate = settings?.platformCommissionPercent == null ? null : Number(settings.platformCommissionPercent);
    const commissionConfigured = rate !== null && Number.isFinite(rate) && rate >= 0 && rate <= 100;
    return { commissionConfigured, commissionPercent: commissionConfigured ? rate : null, payments };
  }

  async reconcileSettlementLedgerForAdmin(adminId: string, paymentId: string) {
    return this.prisma.$transaction(async tx => {
      const payment = await tx.payment.findUnique({
        where: { id: paymentId },
        include: { order: { include: { vendorOrders: { select: { id: true, vendorId: true, subtotal: true } } } } },
      });
      if (!payment) throw new NotFoundException('Payment record not found.');
      if (payment.status !== PaymentStatus.SUCCESS) {
        throw new ConflictException('Only verified successful payments can be reconciled to the seller ledger.');
      }
      if (payment.order.status === OrderStatus.CANCELLED || payment.order.status === OrderStatus.REFUNDED) {
        throw new ConflictException('Cancelled or refunded orders require separate payment reconciliation and cannot receive seller credits.');
      }
      if (!payment.order.vendorOrders.length) {
        throw new ConflictException('This order has no seller allocations to reconcile.');
      }
      const createdEntries = await this.postSettlementLedgerEntries(tx, payment, payment.order, adminId);
      return { reconciled: true, paymentId: payment.id, orderId: payment.orderId, createdEntries };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async listManualPaymentsForAdmin() {
    return this.prisma.payment.findMany({
      where: { provider: { in: [PaymentMethod.BANK_TRANSFER, PaymentMethod.CASH_ON_DELIVERY] }, status: PaymentStatus.PENDING, order: { is: { status: { notIn: [OrderStatus.CANCELLED, OrderStatus.REFUNDED] } } } },
      orderBy: { createdAt: 'asc' },
      take: 100,
      include: { order: { select: { id: true, orderNumber: true, total: true, currency: true, createdAt: true, customer: { select: { firstName: true, lastName: true, email: true, phone: true } }, vendorOrders: { select: { status: true } } } } },
    });
  }

  private async postSettlementLedgerEntries(
    tx: Prisma.TransactionClient,
    payment: { id: string; orderId: string },
    order: { id: string; orderNumber: string; vendorOrders?: Array<{ id: string; vendorId: string; subtotal: Prisma.Decimal | number | string }> },
    createdById?: string,
  ) {
    if (!order.vendorOrders?.length) return 0;
    if (!tx.storeSettings?.findUnique || !tx.vendorLedgerEntry?.createMany) {
      throw new ConflictException('Seller settlement ledger is unavailable. Payment settlement was not completed.');
    }
    const settings = await tx.storeSettings.findUnique({
      where: { id: 'default' },
      select: { platformCommissionPercent: true },
    });
    if (settings?.platformCommissionPercent == null) {
      throw new ConflictException('Marketplace commission policy must be configured before payment settlement can be completed.');
    }

    const commissionRate = Number(settings.platformCommissionPercent);
    if (!Number.isFinite(commissionRate) || commissionRate < 0 || commissionRate > 100) {
      throw new ConflictException('Marketplace commission policy is invalid. Seller ledger entries were not posted.');
    }

    const entries: Prisma.VendorLedgerEntryCreateManyInput[] = [];
    for (const group of order.vendorOrders) {
      const grossKobo = Math.round(Number(group.subtotal) * 100);
      if (!Number.isSafeInteger(grossKobo) || grossKobo < 0) {
        throw new ConflictException('A seller order subtotal is invalid. Seller ledger entries were not posted.');
      }
      const commissionKobo = Math.round(grossKobo * commissionRate / 100);
      const sellerCreditKobo = grossKobo - commissionKobo;
      if (sellerCreditKobo > 0) entries.push({
        vendorId: group.vendorId, orderId: payment.orderId, vendorOrderId: group.id, paymentId: payment.id,
        entryType: 'SELLER_CREDIT', amount: sellerCreditKobo / 100, currency: 'NGN',
        sourceKey: `settlement:${payment.id}:${group.id}:seller-credit`,
        description: `Seller earnings for ${order.orderNumber} after ${commissionRate}% marketplace commission.`,
        ...(createdById ? { createdById } : {}),
      });
      if (commissionKobo > 0) entries.push({
        vendorId: group.vendorId, orderId: payment.orderId, vendorOrderId: group.id, paymentId: payment.id,
        entryType: 'MARKETPLACE_COMMISSION', amount: commissionKobo / 100, currency: 'NGN',
        sourceKey: `settlement:${payment.id}:${group.id}:commission`,
        description: `Marketplace commission at ${commissionRate}% on product subtotal; delivery excluded.`,
        ...(createdById ? { createdById } : {}),
      });
    }
    if (!entries.length) return 0;
    const result = await tx.vendorLedgerEntry.createMany({ data: entries, skipDuplicates: true });
    return result.count;
  }

  async confirmManualPayment(adminId: string, paymentId: string) {
    return this.prisma.$transaction(async tx => {
      const payment = await tx.payment.findUnique({ where: { id: paymentId }, include: { order: { include: { vendorOrders: { select: { id: true, vendorId: true, status: true, subtotal: true } } } } } });
      if (!payment || (payment.provider !== PaymentMethod.BANK_TRANSFER && payment.provider !== PaymentMethod.CASH_ON_DELIVERY)) {
        throw new NotFoundException('Manual payment record not found.');
      }
      if (payment.status !== PaymentStatus.PENDING) throw new ConflictException('This payment has already been processed.');
      if (payment.order.status === OrderStatus.CANCELLED || payment.order.status === OrderStatus.REFUNDED) throw new ConflictException('Cancelled or refunded orders cannot be settled.');
      if (payment.provider === PaymentMethod.CASH_ON_DELIVERY && (payment.order.vendorOrders.length === 0 || payment.order.vendorOrders.some(group => group.status !== 'DELIVERED'))) {
        throw new ConflictException('Cash on delivery can only be confirmed after every seller marks the order delivered.');
      }
      if (payment.provider === PaymentMethod.BANK_TRANSFER && !payment.transferReference) {
        throw new ConflictException('The customer has not submitted a transfer reference yet.');
      }
      const changed = await tx.payment.updateMany({
        where: {
          id: payment.id,
          status: PaymentStatus.PENDING,
          ...(payment.provider === PaymentMethod.BANK_TRANSFER ? { transferReference: { not: null } } : {}),
          order: {
            is: {
              ...(payment.provider === PaymentMethod.BANK_TRANSFER
                ? { status: OrderStatus.PENDING }
                : {
                    status: { notIn: [OrderStatus.CANCELLED, OrderStatus.REFUNDED] },
                    vendorOrders: { every: { status: VendorOrderStatus.DELIVERED } },
                  }),
            },
          },
        },
        data: { status: PaymentStatus.SUCCESS, verifiedAt: new Date(), verifiedById: adminId },
      });
      if (changed.count !== 1) throw new ConflictException('This payment was processed by another administrator.');
      if (payment.provider === PaymentMethod.BANK_TRANSFER) {
        const orderChanged = await tx.order.updateMany({
          where: { id: payment.orderId, status: OrderStatus.PENDING },
          data: { status: OrderStatus.PAID },
        });
        if (orderChanged.count !== 1) throw new ConflictException('The order is no longer awaiting payment. Manual settlement was not applied.');
      }
      await this.postSettlementLedgerEntries(tx, payment, payment.order);
      await tx.notification.create({ data: {
        userId: payment.order.customerId, type: 'PAYMENT_SUCCESS',
        title: 'Payment confirmed', message: `Payment for order ${payment.order.orderNumber} has been confirmed.`,
        href: `/orders/${payment.orderId}`,
      } });
      return { confirmed: true, paymentId: payment.id, orderId: payment.orderId, status: PaymentStatus.SUCCESS };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }


  async listRefundRequestsForAdmin() {
    return this.prisma.refundRequest.findMany({
      orderBy: [{ requestedAt: 'asc' }, { id: 'asc' }],
      take: 100,
      include: {
        payment: {
          select: {
            id: true, provider: true, providerRef: true, status: true, amount: true, currency: true,
            order: { select: {
              id: true, orderNumber: true, status: true,
              customer: { select: { id: true, firstName: true, lastName: true, email: true } },
            } },
          },
        },
      },
    });
  }

  async requestRefundForCustomer(customerId: string, orderId: string, reason: string) {
    if (typeof reason !== 'string' || reason.trim().length < 5 || reason.trim().length > 500) {
      throw new BadRequestException('Provide a refund reason between 5 and 500 characters.');
    }
    return this.prisma.$transaction(async tx => {
      const payment = await tx.payment.findFirst({
        where: { orderId, order: { customerId } },
        include: { order: { select: { id: true, orderNumber: true, customerId: true, status: true } } },
      });
      if (!payment) throw new NotFoundException('Order payment not found.');
      if (payment.status !== PaymentStatus.SUCCESS) {
        throw new ConflictException('Only successfully paid orders can enter the refund workflow.');
      }
      if (payment.order.status === OrderStatus.REFUNDED) {
        throw new ConflictException('This order has already been refunded.');
      }
      const existing = await tx.refundRequest.findUnique({ where: { paymentId: payment.id } });
      if (existing) throw new ConflictException('A refund request already exists for this order.');
      const refund = await tx.refundRequest.create({
        data: {
          paymentId: payment.id,
          amount: payment.amount,
          currency: payment.currency,
          reason: reason.trim(),
          requestedById: customerId,
        },
        select: { id: true, status: true, amount: true, currency: true, reason: true, requestedAt: true },
      });
      const admins = await tx.user.findMany({
        where: { role: UserRole.ADMIN, isActive: true },
        select: { id: true },
      });
      await tx.notification.createMany({
        data: [
          {
            userId: customerId,
            type: 'REFUND_REQUESTED',
            title: 'Refund request submitted',
            message: `Your refund request for order ${payment.order.orderNumber} has been submitted for review.`,
            href: `/orders/${payment.order.id}`,
          },
          ...admins.map(admin => ({
            userId: admin.id,
            type: 'REFUND_REQUESTED',
            title: 'Customer refund request',
            message: `A customer submitted a refund request for order ${payment.order.orderNumber}.`,
            href: '/admin',
          })),
        ],
      });
      return refund;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async getCustomerRefundRequest(customerId: string, orderId: string) {
    const payment = await this.prisma.payment.findFirst({
      where: { orderId, order: { customerId } },
      select: {
        refundRequest: {
          select: {
            id: true, status: true, amount: true, currency: true, reason: true,
            resolutionNote: true, requestedAt: true, processedAt: true,
          },
        },
      },
    });
    if (!payment) throw new NotFoundException('Order payment not found.');
    return payment.refundRequest;
  }

  async requestRefundForAdmin(adminId: string, paymentId: string, reason: string) {
    if (typeof reason !== 'string' || reason.trim().length < 5 || reason.trim().length > 500) {
      throw new BadRequestException('Provide a refund reason between 5 and 500 characters.');
    }
    return this.prisma.$transaction(async tx => {
      const payment = await tx.payment.findUnique({
        where: { id: paymentId },
        include: { order: { select: { id: true, orderNumber: true, customerId: true, status: true } } },
      });
      if (!payment) throw new NotFoundException('Payment record not found.');
      if (payment.status !== PaymentStatus.SUCCESS) {
        throw new ConflictException('Only successfully settled payments can enter the refund workflow.');
      }
      if (payment.order.status === OrderStatus.REFUNDED) {
        throw new ConflictException('This payment or order has already been refunded.');
      }
      const existing = await tx.refundRequest.findUnique({ where: { paymentId } });
      if (existing) throw new ConflictException('A refund request already exists for this payment.');
      const refund = await tx.refundRequest.create({
        data: {
          paymentId,
          amount: payment.amount,
          currency: payment.currency,
          reason: reason.trim(),
          requestedById: adminId,
        },
      });
      await tx.notification.create({ data: {
        userId: payment.order.customerId,
        type: 'REFUND_REQUESTED',
        title: 'Refund review started',
        message: `A refund review has been opened for order ${payment.order.orderNumber}. We will notify you when it is resolved.`,
        href: `/orders/${payment.order.id}`,
      } });
      return refund;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async updateRefundRequestForAdmin(
    adminId: string,
    refundId: string,
    nextStatus: RefundStatus,
    externalReference?: string,
    resolutionNote?: string,
  ) {
    if (![RefundStatus.PROCESSING, RefundStatus.COMPLETED, RefundStatus.REJECTED].some(status => status === nextStatus)) {
      throw new BadRequestException('Invalid refund status transition.');
    }
    const reference = typeof externalReference === 'string' ? externalReference.trim() : '';
    const note = typeof resolutionNote === 'string' ? resolutionNote.trim() : '';
    if (nextStatus === RefundStatus.COMPLETED && (reference.length < 5 || reference.length > 120)) {
      throw new BadRequestException('A confirmed external refund reference (5–120 characters) is required before completion.');
    }
    if (note.length > 1000) throw new BadRequestException('Resolution note cannot exceed 1,000 characters.');

    return this.prisma.$transaction(async tx => {
      const refund = await tx.refundRequest.findUnique({
        where: { id: refundId },
        include: { payment: { include: { order: { select: { id: true, orderNumber: true, customerId: true, status: true, pointsRedeemed: true, vendorOrders: { select: { id: true, vendorId: true, subtotal: true, status: true, items: { select: { productId: true, quantity: true, flashSaleItemId: true } } } } } } } } },
      });
      if (!refund) throw new NotFoundException('Refund request not found.');
      const vendorOrders = refund.payment.order.vendorOrders || [];
      const allowed: Record<RefundStatus, RefundStatus[]> = {
        REQUESTED: [RefundStatus.PROCESSING, RefundStatus.REJECTED],
        PROCESSING: [RefundStatus.COMPLETED, RefundStatus.REJECTED],
        COMPLETED: [],
        REJECTED: [],
      };
      if (!allowed[refund.status].includes(nextStatus)) {
        throw new ConflictException(`Cannot change refund from ${refund.status} to ${nextStatus}.`);
      }
      if (nextStatus === RefundStatus.COMPLETED && refund.status !== RefundStatus.PROCESSING) {
        throw new ConflictException('A refund must be marked processing before it can be completed.');
      }
      if (nextStatus === RefundStatus.COMPLETED && vendorOrders.some(group =>
        group.status === VendorOrderStatus.PROCESSING || group.status === VendorOrderStatus.SHIPPED
      )) {
        throw new ConflictException('This refund cannot be completed while seller fulfilment is processing or in transit. Resolve or complete the seller fulfilment first.');
      }
      const changed = await tx.refundRequest.updateMany({
        where: { id: refund.id, status: refund.status },
        data: {
          status: nextStatus,
          processedById: adminId,
          ...(nextStatus === RefundStatus.COMPLETED ? { externalReference: reference, processedAt: new Date() } : {}),
          ...(note ? { resolutionNote: note } : {}),
        },
      });
      if (changed.count !== 1) throw new ConflictException('Another administrator updated this refund. Refresh and try again.');

      if (nextStatus === RefundStatus.COMPLETED) {
        const payoutEntries = tx.vendorLedgerEntry?.findMany
          ? await tx.vendorLedgerEntry.findMany({
              where: { orderId: refund.payment.orderId, entryType: { in: [VendorLedgerEntryType.SELLER_PAYOUT, VendorLedgerEntryType.PAYOUT_REVERSAL] } },
              select: { vendorOrderId: true, entryType: true, amount: true },
            })
          : [];
        const netPaidOutByVendorOrder = new Map<string, number>();
        for (const entry of payoutEntries) {
          const key = entry.vendorOrderId || 'unallocated';
          const amount = Math.round(Number(entry.amount) * 100);
          netPaidOutByVendorOrder.set(key, (netPaidOutByVendorOrder.get(key) || 0) + (entry.entryType === VendorLedgerEntryType.SELLER_PAYOUT ? amount : -amount));
        }
        if ([...netPaidOutByVendorOrder.values()].some(amount => amount > 0)) {
          throw new ConflictException('Seller earnings for this order have already been paid out. Reconcile recovery of the seller funds before completing this refund.');
        }
        const vendorIds = refund.payment.order.vendorOrders?.map(group => group.vendorId) || [];
        if (vendorIds.length && tx.vendorPayoutRequest?.findFirst) {
          const reservedPayout = await tx.vendorPayoutRequest.findFirst({
            where: { vendorId: { in: vendorIds }, status: 'APPROVED' },
            select: { id: true },
          });
          if (reservedPayout) {
            throw new ConflictException('A seller payout is approved or being processed for this order’s vendor. Complete or cancel that payout before finalizing the refund.');
          }
        }
        const paymentChanged = await tx.payment.updateMany({
          where: { id: refund.paymentId, status: PaymentStatus.SUCCESS },
          data: { status: PaymentStatus.REFUNDED },
        });
        if (paymentChanged.count !== 1) throw new ConflictException('The payment is no longer in a refundable settled state.');

        if (tx.vendorLedgerEntry?.findMany && tx.vendorLedgerEntry?.createMany) {
          const originalLedgerEntries = await tx.vendorLedgerEntry.findMany({
            where: {
              orderId: refund.payment.orderId,
              entryType: { in: ['SELLER_CREDIT', 'MARKETPLACE_COMMISSION'] },
            },
            select: { vendorId: true, vendorOrderId: true, amount: true },
          });
          const reversedByVendorOrder = new Map<string, { vendorId: string; amountKobo: number }>();
          for (const entry of originalLedgerEntries) {
            if (!entry.vendorOrderId) continue;
            const current = reversedByVendorOrder.get(entry.vendorOrderId) ?? { vendorId: entry.vendorId, amountKobo: 0 };
            current.amountKobo += Math.round(Number(entry.amount) * 100);
            reversedByVendorOrder.set(entry.vendorOrderId, current);
          }
          if (reversedByVendorOrder.size) {
            await tx.vendorLedgerEntry.createMany({
              data: [...reversedByVendorOrder.entries()].map(([vendorOrderId, entry]) => ({
                vendorId: entry.vendorId,
                orderId: refund.payment.orderId,
                vendorOrderId,
                paymentId: refund.paymentId,
                entryType: 'REFUND_REVERSAL' as const,
                amount: entry.amountKobo / 100,
                currency: refund.currency,
                sourceKey: `refund-reversal:${refund.id}:${vendorOrderId}`,
                createdById: adminId,
                description: `Reversal of seller earnings and commission for refunded order ${refund.payment.order.orderNumber}.`,
              })),
              skipDuplicates: true,
            });
          }
  
  
        }

        // Stop any seller groups that have not started, and return their
        // reserved inventory. Never refund while items are being prepared or
        // are in transit; delivered/cancelled groups are left untouched.
        for (const group of vendorOrders.filter(item => item.status === VendorOrderStatus.PENDING)) {
          const groupChanged = await tx.vendorOrder.updateMany({
            where: { id: group.id, status: VendorOrderStatus.PENDING },
            data: { status: VendorOrderStatus.CANCELLED },
          });
          if (groupChanged.count !== 1) throw new ConflictException('Seller fulfilment changed while the refund was being completed. Refresh and reconcile the order.');
          for (const item of group.items) {
            const released = await tx.product.update({
              where: { id: item.productId },
              data: { stock: { increment: item.quantity } },
              select: { stock: true, vendorId: true, name: true },
            });
            await tx.inventoryStockMovement.create({
              data: {
                productId: item.productId,
                vendorId: released.vendorId,
                orderId: refund.payment.orderId,
                movementType: 'RESERVATION_RELEASED',
                quantityDelta: item.quantity,
                stockBefore: released.stock - item.quantity,
                stockAfter: released.stock,
                actorId: adminId,
                actorRole: 'ADMIN',
                reason: 'Inventory reservation released after refund completion.',
                sourceKey: `refund-release:${refund.id}:${item.productId}`,
              },
            });
            if (released.stock - item.quantity <= 0 && released.stock > 0) {
              await notifyBackInStockSubscribers(tx, item.productId);
            }
            if (item.flashSaleItemId) {
              await tx.flashSaleItem.updateMany({
                where: { id: item.flashSaleItemId, soldQuantity: { gte: item.quantity } },
                data: { soldQuantity: { decrement: item.quantity } },
              });
            }
          }
        }

        const earnedRewardCredits = await tx.rewardLedgerEntry.findMany({
          where: {
            sourceOrderId: refund.payment.orderId,
            entryType: { in: ['ORDER_EARN', 'REFERRAL_BONUS', 'REFERRAL_WELCOME'] },
            pointsDelta: { gt: 0 },
          },
          select: { id: true, userId: true, pointsDelta: true, sourceKey: true },
        });
        if (earnedRewardCredits.length) {
          await tx.rewardLedgerEntry.createMany({
            data: earnedRewardCredits.map(entry => ({
              userId: entry.userId,
              pointsDelta: -entry.pointsDelta,
              entryType: 'REFUND_REWARD_REVERSAL',
              sourceOrderId: refund.payment.orderId,
              sourceKey: 'refund-reward-reversal:' + entry.id,
              description: 'Reversed reward credit ' + entry.sourceKey + ' after the originating order refund.',
            })),
            skipDuplicates: true,
          });
        }
        if (refund.payment.order.pointsRedeemed > 0) {
          await tx.rewardLedgerEntry.createMany({
            data: [{
              userId: refund.payment.order.customerId,
              pointsDelta: refund.payment.order.pointsRedeemed,
              entryType: 'CHECKOUT_REDEMPTION_REVERSAL',
              sourceOrderId: refund.payment.orderId,
              sourceKey: 'order:' + refund.payment.orderId + ':redeem-reversal',
              description: 'Returned ' + refund.payment.order.pointsRedeemed.toLocaleString() + ' loyalty points after the order refund.',
            }],
            skipDuplicates: true,
          });
        }

        // Preserve CANCELLED as the order lifecycle outcome for late-settled
        // cancelled orders; payment/refund state is tracked independently.
        await tx.order.updateMany({
          where: { id: refund.payment.orderId, status: { notIn: [OrderStatus.CANCELLED, OrderStatus.REFUNDED] } },
          data: { status: OrderStatus.REFUNDED },
        });
      }

      if (nextStatus === RefundStatus.COMPLETED || nextStatus === RefundStatus.REJECTED) {
        await tx.notification.create({ data: {
          userId: refund.payment.order.customerId,
          type: nextStatus === RefundStatus.COMPLETED ? 'REFUND_COMPLETED' : 'REFUND_REJECTED',
          title: nextStatus === RefundStatus.COMPLETED ? 'Refund completed' : 'Refund request not approved',
          message: nextStatus === RefundStatus.COMPLETED
            ? `Your refund for order ${refund.payment.order.orderNumber} has been recorded as completed. Reference: ${reference}.`
            : `Your refund request for order ${refund.payment.order.orderNumber} was not approved. ${note || 'Please contact marketplace support for details.'}`,
          href: `/orders/${refund.payment.orderId}`,
        } });
      }
      return tx.refundRequest.findUniqueOrThrow({ where: { id: refund.id }, include: { payment: { select: { status: true, orderId: true } } } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  private async reconcile(reference: string, reconciledById?: string) {
    const verified = await this.paystack<{
      reference: string;
      status: string;
      amount: number;
      currency: string;
      metadata?: { orderId?: string; orderNumber?: string; paymentId?: string };
    }>(`/transaction/verify/${encodeURIComponent(reference)}`);
    const attempt = await this.prisma.paymentAttempt.findUnique({ where: { providerRef: reference } });
    if (!attempt) return { accepted: false };
    if (verified.status === 'failed' || verified.status === 'abandoned' || verified.status === 'timeout') {
      await this.prisma.$transaction(async tx => {
        await tx.paymentAttempt.updateMany({
          where: { id: attempt.id, status: { in: [PaymentStatus.INITIATED, PaymentStatus.PENDING] } },
          data: { status: PaymentStatus.FAILED },
        });
        await tx.payment.updateMany({
          where: { id: attempt.paymentId, providerRef: reference, status: { in: [PaymentStatus.INITIATED, PaymentStatus.PENDING] } },
          data: { status: PaymentStatus.FAILED },
        });
      });
      return { accepted: false, providerStatus: verified.status };
    }
    if (verified.status !== 'success') return { accepted: false, providerStatus: verified.status };
    const payment = await this.prisma.payment.findUnique({ where: { id: attempt.paymentId }, include: { order: { include: { vendorOrders: { select: { id: true, vendorId: true, subtotal: true } } } } } });
    if (!payment) return { accepted: false };
    // Reconcile against both the immutable attempt snapshot and the canonical
    // payment record. A valid provider success in a different currency, or a
    // stale/mismatched attempt amount, must never settle this order.
    const expectedKobo = Math.round(Number(attempt.amount) * 100);
    const paymentKobo = Math.round(Number(payment.amount) * 100);
    if (verified.currency !== 'NGN' || attempt.currency !== payment.currency || payment.currency !== 'NGN' || !Number.isSafeInteger(paymentKobo) || paymentKobo !== expectedKobo) {
      throw new ConflictException('Verified payment currency or amount does not match the marketplace payment record.');
    }
    const alreadySucceeded = attempt.status === PaymentStatus.SUCCESS;
    const duplicateSuccessfulAttempt = payment.status === PaymentStatus.SUCCESS && payment.providerRef !== reference && !alreadySucceeded;
    if (
      verified.reference !== reference ||
      verified.amount !== expectedKobo ||
      (verified.metadata?.orderId && verified.metadata.orderId !== payment.orderId) ||
      (verified.metadata?.orderNumber && verified.metadata.orderNumber !== payment.order.orderNumber) ||
      (verified.metadata?.paymentId && verified.metadata.paymentId !== payment.id)
    ) {
      throw new ConflictException('Verified payment details do not match the marketplace order.');
    }

    await this.prisma.$transaction(async tx => {
      const attemptChanged = await tx.paymentAttempt.updateMany({
        where: { id: attempt.id, status: { notIn: [PaymentStatus.SUCCESS, PaymentStatus.REFUNDED] } },
        data: { status: PaymentStatus.SUCCESS, verifiedAt: new Date() },
      });
      const changed = await tx.payment.updateMany({
        where: { id: payment.id, provider: PaymentMethod.PAYSTACK, status: { notIn: [PaymentStatus.SUCCESS, PaymentStatus.REFUNDED] } },
        data: { status: PaymentStatus.SUCCESS, verifiedAt: new Date() },
      });
      if (changed.count !== 1) {
        // A previously successful payment may predate commission configuration.
        // Reverification safely backfills its idempotent seller-ledger entries
        // after the policy is configured, without repeating payment state changes.
        if (payment.status === PaymentStatus.SUCCESS &&
            payment.order.status !== OrderStatus.CANCELLED &&
            payment.order.status !== OrderStatus.REFUNDED) {
          await this.postSettlementLedgerEntries(tx, payment, payment.order, reconciledById);
        }
        if (duplicateSuccessfulAttempt && attemptChanged.count === 1) {
          const admins = await tx.user.findMany({ where: { role: UserRole.ADMIN, isActive: true }, select: { id: true } });
          if (admins.length) await tx.notification.createMany({ data: admins.map(admin => ({
            userId: admin.id,
            type: 'DUPLICATE_PAYMENT_ATTEMPT_SUCCESS',
            title: 'Additional payment received for an order',
            message: `Paystack confirmed more than one successful attempt for order ${payment.order.orderNumber}. Review the additional charge and arrange reconciliation; seller credits were not duplicated.`,
            href: '/admin/orders',
          })) });
        }
        return;
      }

      const currentOrder = await tx.order.findUnique({
        where: { id: payment.orderId },
        select: { status: true },
      });
      if (!currentOrder) return;
      const cancelled = currentOrder.status === OrderStatus.CANCELLED || currentOrder.status === OrderStatus.REFUNDED;
      if (!cancelled) {
        // Only transition an unpaid order. Never overwrite fulfilment or a
        // terminal order state when a delayed provider event arrives.
        const orderChanged = await tx.order.updateMany({
          where: { id: payment.orderId, status: OrderStatus.PENDING },
          data: { status: OrderStatus.PAID },
        });
        if (orderChanged.count === 1) {
          await this.webhooks?.recordEvent(tx, 'order.paid', {
            orderId: payment.order.id, orderNumber: payment.order.orderNumber,
            paymentId: payment.id, provider: payment.provider, providerReference: reference,
            amount: payment.amount.toString(), currency: payment.currency, paidAt: new Date().toISOString(),
          });
        }
      }

      if (!cancelled) {
        await this.postSettlementLedgerEntries(tx, payment, payment.order, reconciledById);
      }

      await tx.notification.create({ data: {
        userId: payment.order.customerId,
        type: cancelled ? 'PAYMENT_RECONCILIATION_REQUIRED' : 'PAYMENT_SUCCESS',
        title: cancelled ? 'Payment received — support review required' : 'Payment confirmed',
        message: cancelled
          ? `Paystack confirmed funds for cancelled or refunded order ${payment.order.orderNumber}. Contact marketplace support for reconciliation; the order has not been reopened.`
          : `Payment for order ${payment.order.orderNumber} has been confirmed.`,
        href: `/orders/${payment.orderId}`,
      } });

      if (cancelled) {
        const admins = await tx.user.findMany({ where: { role: UserRole.ADMIN, isActive: true }, select: { id: true } });
        if (admins.length) {
          await tx.notification.createMany({ data: admins.map(admin => ({
            userId: admin.id,
            type: 'PAYMENT_RECONCILIATION_REQUIRED',
            title: 'Payment received for cancelled order',
            message: `Paystack confirmed funds for cancelled or refunded order ${payment.order.orderNumber}. Review the payment and arrange the appropriate refund or resolution.`,
            href: `/admin/orders`,
          })) });
        }
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return { accepted: true, providerStatus: verified.status };
  }

  async verifyForCustomer(customerId: string, reference: string) {
    const attempt = await this.prisma.paymentAttempt.findFirst({
      where: { providerRef: reference, payment: { order: { customerId } } },
      select: { id: true, paymentId: true, providerChannel: true, status: true },
    });
    const payment = attempt ? await this.prisma.payment.findUnique({ where: { id: attempt.paymentId }, select: { id: true, providerChannel: true } }) : null;
    if (!payment) throw new NotFoundException('Payment reference not found.');

    if (attempt!.providerChannel === 'pay_with_bank') {
      const charge = await this.paystack<{ status: string; display_text?: string; url?: string }>(`/charge/${encodeURIComponent(reference)}`);
      if (charge.status === 'failed' || charge.status === 'timeout') {
        await this.prisma.paymentAttempt.updateMany({ where: { id: attempt!.id, status: { in: [PaymentStatus.INITIATED, PaymentStatus.PENDING] } }, data: { status: PaymentStatus.FAILED } });
        await this.prisma.payment.updateMany({
          where: { id: payment.id, providerRef: reference, status: { in: [PaymentStatus.INITIATED, PaymentStatus.PENDING] } },
          data: { status: PaymentStatus.FAILED },
        });
      } else if (charge.status !== 'success') {
        const current = await this.prisma.payment.findUnique({ where: { id: payment.id }, select: { providerData: true } });
        const currentData = current?.providerData && typeof current.providerData === 'object' && !Array.isArray(current.providerData) ? current.providerData as Prisma.InputJsonObject : {};
        await this.prisma.payment.updateMany({
          where: { id: payment.id, providerRef: reference, status: { in: [PaymentStatus.INITIATED, PaymentStatus.PENDING] } },
          data: { status: PaymentStatus.PENDING, providerData: { ...currentData, nextAction: charge.status, displayText: charge.display_text || 'Your bank authorization is being processed.', url: this.paystackAuthorizationUrl(charge.url) || currentData.url || null } },
        });
        await this.prisma.paymentAttempt.updateMany({ where: { id: attempt!.id, status: { in: [PaymentStatus.INITIATED, PaymentStatus.PENDING] } }, data: { status: PaymentStatus.PENDING } });
        return { reference, status: 'pending', nextAction: charge.status };
      }
    }

    await this.reconcile(reference);

    // The provider can confirm a late payment after an order was cancelled,
    // or return a reference whose payment was already refunded. A validated
    // Paystack event is not the same thing as a currently payable order.
    const current = await this.prisma.payment.findUnique({
      where: { id: payment.id },
      select: { status: true, order: { select: { status: true } } },
    });
    if (!current) throw new NotFoundException('Payment record not found.');

    if (
      current.status === PaymentStatus.SUCCESS &&
      (current.order.status === OrderStatus.CANCELLED || current.order.status === OrderStatus.REFUNDED)
    ) {
      return { reference, status: 'reconciliation_required' };
    }
    if (current.status === PaymentStatus.REFUNDED) return { reference, status: 'refunded' };
    if (current.status === PaymentStatus.SUCCESS) return { reference, status: 'success' };
    if (current.status === PaymentStatus.FAILED) return { reference, status: 'failed' };
    return { reference, status: 'pending' };
  }

  async handleWebhook(body: any, rawBody?: Buffer, modernSignature?: string, legacySignature?: string) {
    if (!rawBody) throw new UnauthorizedException('Payment webhook signature is missing.');

    // Prefer Paystack's timestamped webhook signing secret. Do not downgrade to
    // the legacy header when a modern signature was supplied but is invalid.
    if (modernSignature) {
      const signingSecret = process.env.PAYSTACK_WEBHOOK_SECRET;
      if (!signingSecret?.startsWith('whsec_') || !this.verifyModernWebhookSignature(rawBody, modernSignature, signingSecret)) {
        throw new UnauthorizedException('Payment webhook signature is invalid.');
      }
    } else {
      const key = this.secret;
      if (!legacySignature || !/^[0-9a-f]{128}$/i.test(legacySignature)) {
        throw new UnauthorizedException('Payment webhook signature is missing or invalid.');
      }
      const expected = createHmac('sha512', key).update(rawBody).digest();
      const supplied = Buffer.from(legacySignature, 'hex');
      if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
        throw new UnauthorizedException('Payment webhook signature is invalid.');
      }
    }

    if (body?.event === 'charge.success' && typeof body?.data?.reference === 'string') {
      await this.reconcile(body.data.reference);
    } else if (body?.event === 'charge.failed' && typeof body?.data?.reference === 'string') {
      const attempt = await this.prisma.paymentAttempt.findUnique({ where: { providerRef: body.data.reference } });
      if (attempt) {
        await this.prisma.paymentAttempt.updateMany({ where: { id: attempt.id, status: { in: [PaymentStatus.INITIATED, PaymentStatus.PENDING] } }, data: { status: PaymentStatus.FAILED } });
        await this.prisma.payment.updateMany({
          where: { id: attempt.paymentId, providerRef: body.data.reference, status: { in: [PaymentStatus.INITIATED, PaymentStatus.PENDING] } },
          data: { status: PaymentStatus.FAILED },
        });
      }
    }
    return { received: true };
  }

  private verifyModernWebhookSignature(rawBody: Buffer, header: string, signingSecret: string): boolean {
    let timestamp: string | undefined;
    const signatures: string[] = [];
    for (const part of header.split(',')) {
      const separator = part.indexOf('=');
      if (separator < 1) continue;
      const key = part.slice(0, separator).trim();
      const value = part.slice(separator + 1).trim();
      if (key === 't') {
        if (timestamp !== undefined || !/^\d+$/.test(value)) return false;
        timestamp = value;
      } else if (key === 'v1') {
        const colon = value.indexOf(':');
        if (colon < 1) continue;
        const signature = value.slice(colon + 1);
        if (/^[0-9a-f]{128}$/.test(signature)) signatures.push(signature);
      }
    }

    if (!timestamp || signatures.length === 0) return false;
    const signedAt = Number(timestamp);
    if (!Number.isSafeInteger(signedAt) || Math.abs(Math.floor(Date.now() / 1000) - signedAt) > 300) return false;

    const expected = createHmac('sha512', signingSecret)
      .update(timestamp + '.')
      .update(rawBody)
      .digest();
    return signatures.some(signature => {
      const supplied = Buffer.from(signature, 'hex');
      return supplied.length === expected.length && timingSafeEqual(supplied, expected);
    });
  }
}
