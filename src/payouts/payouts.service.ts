import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  RefundStatus,
  Prisma,
  VendorLedgerEntryType,
  VendorOrderStatus,
  VendorPayoutStatus,
  VendorStatus,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { VerifyPayoutAccountDto } from './dto/verify-payout-account.dto';
import { RequestPayoutDto } from './dto/request-payout.dto';
import { ReviewPayoutDto } from './dto/review-payout.dto';
import { MarkPayoutPaidDto } from './dto/mark-payout-paid.dto';

type PaystackEnvelope<T> = { status: boolean; message: string; data: T };
type PayoutBank = { name: string; code: string; active?: boolean; currency?: string };
type EligibleGroup = { id: string; orderId: string; netKobo: number };

@Injectable()
export class PayoutsService {
  constructor(private readonly prisma: PrismaService) {}

  private async paystack<T>(path: string, init?: RequestInit): Promise<T> {
    const secret = process.env.PAYSTACK_SECRET_KEY;
    if (!secret || !secret.startsWith('sk_live_')) {
      throw new BadGatewayException('Live payout account verification is not configured. Contact marketplace support.');
    }
    let response: Response;
    try {
      response = await fetch(`https://api.paystack.co${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${secret}`,
          'Content-Type': 'application/json',
          ...(init?.headers ?? {}),
        },
      });
    } catch {
      throw new BadGatewayException('The bank verification provider is temporarily unreachable. Try again shortly.');
    }
    let payload: PaystackEnvelope<T>;
    try {
      payload = await response.json() as PaystackEnvelope<T>;
    } catch {
      throw new BadGatewayException('The bank verification provider returned an invalid response.');
    }
    if (!response.ok || !payload.status) {
      throw new BadGatewayException(payload.message || 'The bank verification request could not be completed.');
    }
    return payload.data;
  }

  private async approvedVendor(userId: string) {
    const vendor = await this.prisma.vendor.findUnique({
      where: { ownerId: userId },
      select: { id: true, name: true, status: true, payoutAccount: true },
    });
    if (!vendor) throw new NotFoundException('Seller account not found.');
    if (vendor.status !== VendorStatus.APPROVED) {
      throw new ForbiddenException('Only approved sellers can manage payout details.');
    }
    return vendor;
  }

  async listBanks(userId: string) {
    await this.approvedVendor(userId);
    const banks = await this.paystack<PayoutBank[]>('/bank?currency=NGN');
    return (Array.isArray(banks) ? banks : [])
      .filter(bank => bank.active !== false)
      .map(bank => ({ name: bank.name, code: bank.code }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async verifyPayoutAccount(userId: string, dto: VerifyPayoutAccountDto) {
    const vendor = await this.approvedVendor(userId);
    const accountNumber = dto.accountNumber.trim();
    const bankCode = dto.bankCode.trim();
    const banks = await this.paystack<PayoutBank[]>('/bank?currency=NGN');
    const bank = (Array.isArray(banks) ? banks : []).find(item => item.code === bankCode && item.active !== false);
    if (!bank) throw new BadRequestException('Select a supported Nigerian bank.');

    const resolved = await this.paystack<{ account_name: string; account_number: string }>(
      `/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`,
    );
    const accountName = resolved.account_name?.trim();
    if (!accountName || resolved.account_number !== accountNumber) {
      throw new BadRequestException('The bank account could not be verified. Check the account number and bank.');
    }

    const recipient = await this.paystack<{ recipient_code: string }>('/transferrecipient', {
      method: 'POST',
      body: JSON.stringify({
        type: 'nuban',
        name: accountName,
        account_number: accountNumber,
        bank_code: bankCode,
        currency: 'NGN',
        description: `NexaMarket seller payout: ${vendor.name}`,
      }),
    });
    if (!recipient.recipient_code) {
      throw new BadGatewayException('The verified bank account could not be registered for settlement.');
    }

    const account = await this.prisma.vendorPayoutAccount.upsert({
      where: { vendorId: vendor.id },
      create: {
        vendorId: vendor.id,
        bankCode,
        bankName: bank.name,
        accountName,
        accountNumberLast4: accountNumber.slice(-4),
        recipientCode: recipient.recipient_code,
        currency: 'NGN',
        verifiedAt: new Date(),
      },
      update: {
        bankCode,
        bankName: bank.name,
        accountName,
        accountNumberLast4: accountNumber.slice(-4),
        recipientCode: recipient.recipient_code,
        currency: 'NGN',
        verifiedAt: new Date(),
      },
      select: {
        bankName: true,
        accountName: true,
        accountNumberLast4: true,
        currency: true,
        verifiedAt: true,
      },
    });
    return { message: 'Payout bank account verified and saved.', account };
  }

  private async calculateBalance(
    db: Prisma.TransactionClient | PrismaService,
    vendorId: string,
    excludeRequestId?: string,
  ) {
    const groups = await db.vendorOrder.findMany({
      where: {
        vendorId,
        status: VendorOrderStatus.DELIVERED,
        order: {
          is: {
            status: { notIn: [OrderStatus.CANCELLED, OrderStatus.REFUNDED] },
            payment: {
              is: {
                status: PaymentStatus.SUCCESS,
                provider: { in: [PaymentMethod.PAYSTACK, PaymentMethod.BANK_TRANSFER] },
                refundRequest: { isNot: { status: { in: [RefundStatus.REQUESTED, RefundStatus.PROCESSING] } } },
              },
            },
          },
        },
      },
      orderBy: [{ deliveredAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        orderId: true,
        ledgerEntries: {
          where: { entryType: { in: [VendorLedgerEntryType.SELLER_CREDIT, VendorLedgerEntryType.SELLER_PAYOUT, VendorLedgerEntryType.REFUND_REVERSAL] } },
          select: { entryType: true, amount: true },
        },
      },
    });

    const eligibleGroups: EligibleGroup[] = [];
    let eligibleEarningsKobo = 0;
    for (const group of groups) {
      // A full-refund reversal invalidates this vendor-order's earnings.
      if (group.ledgerEntries.some(entry => entry.entryType === VendorLedgerEntryType.REFUND_REVERSAL)) continue;
      const credits = group.ledgerEntries
        .filter(entry => entry.entryType === VendorLedgerEntryType.SELLER_CREDIT)
        .reduce((sum, entry) => sum + Math.round(Number(entry.amount) * 100), 0);
      const payouts = group.ledgerEntries
        .filter(entry => entry.entryType === VendorLedgerEntryType.SELLER_PAYOUT)
        .reduce((sum, entry) => sum + Math.round(Number(entry.amount) * 100), 0);
      const netKobo = Math.max(0, credits - payouts);
      eligibleEarningsKobo += credits;
      if (netKobo > 0) eligibleGroups.push({ id: group.id, orderId: group.orderId, netKobo });
    }

    const paidOut = await db.vendorLedgerEntry.aggregate({
      where: { vendorId, entryType: VendorLedgerEntryType.SELLER_PAYOUT },
      _sum: { amount: true },
    });
    const paidOutKobo = Math.round(Number(paidOut._sum.amount ?? 0) * 100);
    const reservations = await db.vendorPayoutRequest.findMany({
      where: {
        vendorId,
        status: { in: [VendorPayoutStatus.REQUESTED, VendorPayoutStatus.APPROVED] },
        ...(excludeRequestId ? { id: { not: excludeRequestId } } : {}),
      },
      select: { amount: true },
    });
    const reservedKobo = reservations.reduce((sum, request) => sum + Math.round(Number(request.amount) * 100), 0);
    const grossAvailableKobo = eligibleGroups.reduce((sum, group) => sum + group.netKobo, 0);
    return {
      eligibleGroups,
      eligibleEarningsKobo,
      paidOutKobo,
      reservedKobo,
      grossAvailableKobo,
      availableKobo: Math.max(0, grossAvailableKobo - reservedKobo),
    };
  }

  private money(kobo: number) {
    return Number((kobo / 100).toFixed(2));
  }

  async getSummary(userId: string) {
    const vendor = await this.approvedVendor(userId);
    const balance = await this.calculateBalance(this.prisma, vendor.id);
    const [pending, recent] = await Promise.all([
      this.prisma.vendorPayoutRequest.count({
        where: { vendorId: vendor.id, status: { in: [VendorPayoutStatus.REQUESTED, VendorPayoutStatus.APPROVED] } },
      }),
      this.prisma.vendorPayoutRequest.findMany({
        where: { vendorId: vendor.id },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: { id: true, amount: true, currency: true, status: true, bankName: true, accountNumberLast4: true, externalReference: true, createdAt: true, paidAt: true },
      }),
    ]);
    return {
      currency: 'NGN',
      eligibleEarnings: this.money(balance.eligibleEarningsKobo),
      paidOut: this.money(balance.paidOutKobo),
      reserved: this.money(balance.reservedKobo),
      available: this.money(balance.availableKobo),
      payoutAccount: vendor.payoutAccount ? {
        bankName: vendor.payoutAccount.bankName,
        accountName: vendor.payoutAccount.accountName,
        accountNumberLast4: vendor.payoutAccount.accountNumberLast4,
        verifiedAt: vendor.payoutAccount.verifiedAt,
      } : null,
      openRequests: pending,
      recentRequests: recent,
      note: 'Only delivered orders with confirmed Paystack or bank-transfer payments and posted seller credits are eligible. Cash-on-delivery orders are excluded. Requested and approved payouts reserve funds until rejected or paid.',
    };
  }

  async listMyRequests(userId: string) {
    const vendor = await this.approvedVendor(userId);
    return this.prisma.vendorPayoutRequest.findMany({
      where: { vendorId: vendor.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        histories: { orderBy: { createdAt: 'asc' }, select: { fromStatus: true, toStatus: true, note: true, createdAt: true } },
      },
    }).then(items => items.map(item => ({
      id: item.id,
      amount: Number(item.amount),
      currency: item.currency,
      status: item.status,
      bankName: item.bankName,
      accountName: item.accountName,
      accountNumberLast4: item.accountNumberLast4,
      reviewNote: item.reviewNote,
      externalReference: item.externalReference,
      paidAt: item.paidAt,
      createdAt: item.createdAt,
      histories: item.histories,
    })));
  }

  async requestPayout(userId: string, dto: RequestPayoutDto) {
    const vendor = await this.approvedVendor(userId);
    if (!vendor.payoutAccount) throw new ConflictException('Verify and save a payout bank account before requesting settlement.');
    const amountKobo = Math.round(Number(dto.amount) * 100);
    if (!Number.isSafeInteger(amountKobo) || amountKobo <= 0) {
      throw new BadRequestException('Enter a payout amount greater than zero.');
    }

    return this.prisma.$transaction(async tx => {
      const balance = await this.calculateBalance(tx, vendor.id);
      if (amountKobo > balance.availableKobo) {
        throw new ConflictException(`The requested amount exceeds your available settlement balance of NGN ${this.money(balance.availableKobo).toFixed(2)}.`);
      }
      const request = await tx.vendorPayoutRequest.create({
        data: {
          vendorId: vendor.id,
          amount: this.money(amountKobo),
          currency: 'NGN',
          status: VendorPayoutStatus.REQUESTED,
          bankName: vendor.payoutAccount!.bankName,
          accountName: vendor.payoutAccount!.accountName,
          accountNumberLast4: vendor.payoutAccount!.accountNumberLast4,
          recipientCode: vendor.payoutAccount!.recipientCode,
          requestedById: userId,
          histories: { create: { fromStatus: null, toStatus: VendorPayoutStatus.REQUESTED, note: 'Seller submitted a payout request.', changedById: userId } },
        },
        select: { id: true, amount: true, currency: true, status: true, bankName: true, accountNumberLast4: true, createdAt: true },
      });
      return { message: 'Payout request submitted for administrator review.', request };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async listForAdmin(status?: string) {
    const where: Prisma.VendorPayoutRequestWhereInput = {};
    if (status && status !== 'ALL') {
      if (!Object.values(VendorPayoutStatus).includes(status as VendorPayoutStatus)) {
        throw new BadRequestException('Invalid payout request status.');
      }
      where.status = status as VendorPayoutStatus;
    }
    return this.prisma.vendorPayoutRequest.findMany({
      where,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 200,
      select: {
        id: true, vendorId: true, amount: true, currency: true, status: true,
        bankName: true, accountName: true, accountNumberLast4: true,
        requestedById: true, reviewedById: true, reviewNote: true,
        externalReference: true, paidAt: true, createdAt: true, updatedAt: true,
        vendor: { select: { id: true, name: true, owner: { select: { email: true, firstName: true, lastName: true } } } },
        histories: {
          orderBy: { createdAt: 'asc' },
          select: { id: true, fromStatus: true, toStatus: true, note: true, changedById: true, createdAt: true },
        },
      },
    });
  }

  async approve(adminId: string, requestId: string) {
    return this.transition(adminId, requestId, VendorPayoutStatus.APPROVED, 'Payout request approved. An administrator must complete the bank transfer separately.');
  }

  async reject(adminId: string, requestId: string, dto: ReviewPayoutDto) {
    return this.transition(adminId, requestId, VendorPayoutStatus.REJECTED, dto.note.trim());
  }

  async cancel(adminId: string, requestId: string, dto: ReviewPayoutDto) {
    const note = dto.note.trim();
    return this.prisma.$transaction(async tx => {
      const request = await tx.vendorPayoutRequest.findUnique({
        where: { id: requestId },
        select: { id: true, vendorId: true, status: true, vendor: { select: { ownerId: true } } },
      });
      if (!request) throw new NotFoundException('Payout request not found.');
      if (request.status !== VendorPayoutStatus.REQUESTED && request.status !== VendorPayoutStatus.APPROVED) {
        throw new ConflictException('Only an unsettled payout request can be cancelled.');
      }
      const changed = await tx.vendorPayoutRequest.updateMany({
        where: { id: request.id, status: request.status },
        data: { status: VendorPayoutStatus.CANCELLED, reviewedById: adminId, reviewNote: note },
      });
      if (changed.count !== 1) throw new ConflictException('This payout request changed before it could be cancelled.');
      await tx.vendorPayoutHistory.create({
        data: { payoutRequestId: request.id, fromStatus: request.status, toStatus: VendorPayoutStatus.CANCELLED, note, changedById: adminId },
      });
      await tx.notification.create({
        data: {
          userId: request.vendor.ownerId,
          type: 'PAYOUT_CANCELLED',
          title: 'Payout request cancelled',
          message: `Your unsettled payout request was cancelled. ${note}`,
          href: '/vendor/payouts',
        },
      });
      return { cancelled: true, requestId: request.id, status: VendorPayoutStatus.CANCELLED };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  private async transition(adminId: string, requestId: string, next: VendorPayoutStatus, note: string) {
    return this.prisma.$transaction(async tx => {
      const request = await tx.vendorPayoutRequest.findUnique({
        where: { id: requestId },
        select: { id: true, vendorId: true, status: true, amount: true, vendor: { select: { ownerId: true } } },
      });
      if (!request) throw new NotFoundException('Payout request not found.');
      if (request.status !== VendorPayoutStatus.REQUESTED) {
        throw new ConflictException('Only a newly requested payout can be approved or rejected.');
      }
      const changed = await tx.vendorPayoutRequest.updateMany({
        where: { id: request.id, status: VendorPayoutStatus.REQUESTED },
        data: { status: next, reviewedById: adminId, reviewNote: note },
      });
      if (changed.count !== 1) throw new ConflictException('This payout request has already been reviewed.');
      await tx.vendorPayoutHistory.create({
        data: { payoutRequestId: request.id, fromStatus: request.status, toStatus: next, note, changedById: adminId },
      });
      await tx.notification.create({
        data: {
          userId: request.vendor.ownerId,
          type: next === VendorPayoutStatus.APPROVED ? 'PAYOUT_APPROVED' : 'PAYOUT_REJECTED',
          title: next === VendorPayoutStatus.APPROVED ? 'Payout request approved' : 'Payout request declined',
          message: next === VendorPayoutStatus.APPROVED
            ? `Your payout request for NGN ${Number(request.amount).toFixed(2)} has been approved and is awaiting settlement.`
            : `Your payout request was declined. ${note}`,
          href: '/vendor/payouts',
        },
      });
      return { updated: true, requestId: request.id, status: next };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async markPaid(adminId: string, requestId: string, dto: MarkPayoutPaidDto) {
    const externalReference = dto.externalReference.trim();
    const note = dto.note.trim();
    return this.prisma.$transaction(async tx => {
      const request = await tx.vendorPayoutRequest.findUnique({
        where: { id: requestId },
        include: { vendor: { select: { id: true, ownerId: true } } },
      });
      if (!request) throw new NotFoundException('Payout request not found.');
      if (request.status !== VendorPayoutStatus.APPROVED) {
        throw new ConflictException('Only an approved payout request can be marked as paid.');
      }

      const amountKobo = Math.round(Number(request.amount) * 100);
      const balance = await this.calculateBalance(tx, request.vendorId, request.id);
      if (amountKobo > balance.availableKobo) {
        throw new ConflictException('The eligible seller balance has changed. Reconcile the ledger before marking this payout paid.');
      }

      let remaining = amountKobo;
      const debits: Prisma.VendorLedgerEntryCreateManyInput[] = [];
      for (const group of balance.eligibleGroups) {
        if (remaining <= 0) break;
        const allocation = Math.min(group.netKobo, remaining);
        if (allocation <= 0) continue;
        debits.push({
          vendorId: request.vendorId,
          orderId: group.orderId,
          vendorOrderId: group.id,
          entryType: VendorLedgerEntryType.SELLER_PAYOUT,
          amount: this.money(allocation),
          currency: 'NGN',
          sourceKey: `seller-payout:${request.id}:${group.id}`,
          createdById: adminId,
          description: `Seller payout ${externalReference} recorded by an administrator. ${note}`.slice(0, 500),
        });
        remaining -= allocation;
      }
      if (remaining !== 0) throw new ConflictException('The payout could not be fully allocated to delivered seller earnings.');
      if (debits.length) await tx.vendorLedgerEntry.createMany({ data: debits, skipDuplicates: false });

      const changed = await tx.vendorPayoutRequest.updateMany({
        where: { id: request.id, status: VendorPayoutStatus.APPROVED },
        data: { status: VendorPayoutStatus.PAID, externalReference, paidAt: new Date(), reviewedById: adminId, reviewNote: note },
      });
      if (changed.count !== 1) throw new ConflictException('This payout request changed before settlement could be recorded.');
      await tx.vendorPayoutHistory.create({
        data: { payoutRequestId: request.id, fromStatus: VendorPayoutStatus.APPROVED, toStatus: VendorPayoutStatus.PAID, note: `External bank transfer reference: ${externalReference}. ${note}`, changedById: adminId },
      });
      await tx.notification.create({
        data: {
          userId: request.vendor.ownerId,
          type: 'PAYOUT_PAID',
          title: 'Seller payout recorded',
          message: `Your payout of NGN ${Number(request.amount).toFixed(2)} has been marked as settled. Reference: ${externalReference}.`,
          href: '/vendor/payouts',
        },
      });
      return { paid: true, requestId: request.id, amount: Number(request.amount), externalReference };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}
