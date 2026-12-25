import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, UserRole, PaymentStatus, OrderStatus } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class RewardsService {
  constructor(private readonly prisma: PrismaService) {}

  private async ensureReferralCode(userId: string) {
    const current = await this.prisma.user.findUnique({ where: { id: userId }, select: { referralCode: true } });
    if (!current) throw new NotFoundException('Customer account not found.');
    if (current.referralCode) return current.referralCode;
    for (let attempt = 0; attempt < 4; attempt++) {
      const code = randomBytes(5).toString('hex').toUpperCase();
      try {
        const changed = await this.prisma.user.updateMany({ where: { id: userId, referralCode: null }, data: { referralCode: code } });
        if (changed.count) return code;
        const latest = await this.prisma.user.findUnique({ where: { id: userId }, select: { referralCode: true } });
        if (latest?.referralCode) return latest.referralCode;
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error;
      }
    }
    throw new BadRequestException('A referral code could not be generated. Please try again.');
  }

  async dashboard(userId: string) {
    const referralCode = await this.ensureReferralCode(userId);
    const [user, entries, balance, referrals, program] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, referredBy: { select: { firstName: true, lastName: true } } } }),
      this.prisma.rewardLedgerEntry.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 100 }),
      this.prisma.rewardLedgerEntry.aggregate({ where: { userId }, _sum: { pointsDelta: true } }),
      this.prisma.user.findMany({
        where: { referredById: userId },
        select: { id: true, firstName: true, lastName: true, createdAt: true, rewardEntries: { where: { entryType: 'REFERRAL_WELCOME' }, select: { id: true }, take: 1 } },
        orderBy: { createdAt: 'desc' }, take: 100,
      }),
      this.prisma.rewardProgram.findUnique({ where: { id: 'default' } }),
    ]);
    const pointsBalance = balance._sum.pointsDelta ?? 0;
    return {
      referralCode,
      referralLink: `/register?ref=${encodeURIComponent(referralCode)}`,
      pointsBalance,
      rewardsEnabled: Boolean(program?.isActive),
      redemptionEnabled: Boolean(program?.isActive && program?.redemptionEnabled && program.pointsPerNaira > 0),
      redemptionTerms: program ? {
        pointsPerNaira: program.pointsPerNaira,
        minimumRedemptionPoints: program.minimumRedemptionPoints,
        maximumRedemptionPercent: program.maximumRedemptionPercent,
      } : null,
      referredBy: user?.referredBy ?? null,
      referrals: referrals.map(({ rewardEntries: earned, ...referral }) => ({
        ...referral, status: earned.length ? 'REWARDED' : 'PENDING_QUALIFYING_ORDER',
      })),
      entries,
    };
  }

  async getProgram() {
    return this.prisma.rewardProgram.upsert({ where: { id: 'default' }, create: { id: 'default' }, update: {} });
  }

  async updateProgram(adminId: string, input: Record<string, unknown>) {
    const current = await this.getProgram();
    const integerFields = ['pointsPerHundredNaira', 'referrerBonusPoints', 'referredBonusPoints', 'pointsPerNaira', 'minimumRedemptionPoints', 'maximumRedemptionPercent'];
    const data: any = { updatedById: adminId };
    for (const field of integerFields) {
      if (input[field] === undefined) continue;
      const value = input[field];
      if (!Number.isSafeInteger(value) || Number(value) < 0 || Number(value) > 1000000) {
        throw new BadRequestException(`${field} must be a whole number between 0 and 1,000,000.`);
      }
      data[field] = Number(value);
    }
    if (input.maximumRedemptionPercent !== undefined && Number(input.maximumRedemptionPercent) > 100) {
      throw new BadRequestException('maximumRedemptionPercent cannot exceed 100.');
    }
    for (const field of ['isActive', 'redemptionEnabled']) {
      if (input[field] !== undefined) {
        if (typeof input[field] !== 'boolean') throw new BadRequestException(`${field} must be true or false.`);
        data[field] = input[field];
      }
    }
    if (input.redemptionEnabled === true) {
      const pointsPerNaira = data.pointsPerNaira ?? current.pointsPerNaira;
      const minimumRedemptionPoints = data.minimumRedemptionPoints ?? current.minimumRedemptionPoints;
      const maximumRedemptionPercent = data.maximumRedemptionPercent ?? current.maximumRedemptionPercent;
      if (pointsPerNaira < 1 || minimumRedemptionPoints < 1 || maximumRedemptionPercent < 1) {
        throw new BadRequestException('Set a positive points-to-naira rate, minimum redemption, and maximum discount before enabling checkout redemption.');
      }
    }
    return this.prisma.rewardProgram.upsert({
      where: { id: 'default' }, create: { id: 'default', ...data }, update: data,
    });
  }

  async awardForCompletedOrder(tx: Prisma.TransactionClient, orderId: string) {
    const [order, program] = await Promise.all([
      tx.order.findUnique({
        where: { id: orderId },
        select: { id: true, customerId: true, subtotal: true, rewardDiscount: true, currency: true, status: true, payment: { select: { status: true } }, vendorOrders: { select: { status: true, statusHistory: { where: { actorRole: 'CUSTOMER', note: 'Customer confirmed receipt of this shipment.' }, select: { id: true }, take: 1 } } }, returnRequests: { where: { status: { in: ['REQUESTED', 'APPROVED', 'IN_TRANSIT', 'RECEIVED'] } }, select: { id: true }, take: 1 } },
      }),
      tx.rewardProgram.findUnique({ where: { id: 'default' } }),
    ]);
    if (!order || !program?.isActive || order.currency !== 'NGN' || order.payment?.status !== PaymentStatus.SUCCESS ||
        order.status === OrderStatus.CANCELLED || order.status === OrderStatus.REFUNDED ||
        order.vendorOrders.length === 0 || order.vendorOrders.some(shipment => shipment.status !== 'DELIVERED' || shipment.statusHistory.length === 0) || order.returnRequests.length > 0) return;
    const eligibleSpend = Math.max(0, Number(order.subtotal) - Number(order.rewardDiscount ?? 0));
    const orderPoints = Math.floor(eligibleSpend / 100) * program.pointsPerHundredNaira;
    if (orderPoints > 0) {
      await tx.rewardLedgerEntry.createMany({
        data: [{
          userId: order.customerId, pointsDelta: orderPoints, entryType: 'ORDER_EARN',
          sourceKey: `order:${order.id}:earn`, sourceOrderId: order.id,
          description: `Loyalty points earned on order ${order.id}.`,
        }],
        skipDuplicates: true,
      });
    }
    const customer = await tx.user.findUnique({
      where: { id: order.customerId }, select: { referredById: true },
    });
    if (!customer?.referredById || (program.referrerBonusPoints < 1 && program.referredBonusPoints < 1)) return;
    const priorReferralReward = await tx.rewardLedgerEntry.findFirst({
      where: { sourceKey: `referral:${order.customerId}:referrer` }, select: { id: true },
    });
    if (priorReferralReward) return;
    const rewards = [];
    if (program.referrerBonusPoints > 0) rewards.push({
      userId: customer.referredById, pointsDelta: program.referrerBonusPoints, entryType: 'REFERRAL_BONUS',
      sourceKey: `referral:${order.customerId}:referrer`, sourceOrderId: order.id,
      description: 'Referral reward: a customer you invited completed a paid order.',
    });
    if (program.referredBonusPoints > 0) rewards.push({
      userId: order.customerId, pointsDelta: program.referredBonusPoints, entryType: 'REFERRAL_WELCOME',
      sourceKey: `referral:${order.customerId}:referred`, sourceOrderId: order.id,
      description: 'Welcome reward for joining NexaMarket through a referral.',
    });
    if (rewards.length) await tx.rewardLedgerEntry.createMany({ data: rewards, skipDuplicates: true });
    await tx.notification.createMany({ data: [
      { userId: order.customerId, type: 'REFERRAL_REWARD', title: 'Referral reward unlocked', message: 'Your referral reward has been added to your loyalty points.', href: '/account/rewards' },
      { userId: customer.referredById, type: 'REFERRAL_REWARD', title: 'You earned a referral reward', message: 'A customer you invited completed a paid order. Your points have been added.', href: '/account/rewards' },
    ] });
  }
}
