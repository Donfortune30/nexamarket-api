import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { CouponDiscountType, Prisma } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class CouponsService {
  constructor(private readonly prisma: PrismaService) {}

  private normalizeCode(value: unknown) {
    if (typeof value !== 'string') throw new BadRequestException('Enter a valid coupon code.');
    const code = value.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_-]{2,39}$/.test(code)) throw new BadRequestException('Coupon codes must be 3–40 characters and use letters, numbers, hyphens or underscores.');
    return code;
  }

  private parseDate(value: unknown, field: string) {
    const date = new Date(String(value ?? ''));
    if (!value || !Number.isFinite(date.getTime())) throw new BadRequestException(field + ' must be a valid date.');
    return date;
  }

  private money(value: unknown, field: string, allowZero = false) {
    const number = Number(value);
    if (!Number.isFinite(number) || number < (allowZero ? 0 : 0.01) || number > 1000000000) {
      throw new BadRequestException(field + ' must be a valid ' + (allowZero ? 'non-negative' : 'positive') + ' amount.');
    }
    return new Prisma.Decimal(number.toFixed(2));
  }

  private async calculateDiscount(coupon: any, subtotal: Prisma.Decimal) {
    if (subtotal.lt(coupon.minOrderValue)) throw new BadRequestException('This coupon requires a minimum items subtotal of ₦' + Number(coupon.minOrderValue).toLocaleString('en-NG') + '.');
    let amount = coupon.discountType === CouponDiscountType.PERCENTAGE
      ? subtotal.mul(coupon.discountValue).div(100)
      : new Prisma.Decimal(coupon.discountValue);
    if (coupon.maxDiscount && amount.gt(coupon.maxDiscount)) amount = new Prisma.Decimal(coupon.maxDiscount);
    if (amount.gt(subtotal)) amount = subtotal;
    amount = amount.toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN);
    if (amount.lte(0) || amount.gte(subtotal)) throw new BadRequestException('This coupon cannot be applied to this order total.');
    return amount;
  }

  private async ensureUsable(tx: Prisma.TransactionClient | PrismaService, userId: string, codeInput: unknown, subtotal: Prisma.Decimal) {
    const code = this.normalizeCode(codeInput);
    const now = new Date();
    const coupon = await tx.coupon.findUnique({ where: { code } });
    if (!coupon || !coupon.isActive || coupon.startsAt > now || coupon.endsAt <= now) throw new BadRequestException('This coupon is invalid, inactive or expired.');
    if (coupon.usageLimit != null && coupon.usedCount >= coupon.usageLimit) throw new BadRequestException('This coupon has reached its usage limit.');
    const customerUses = await tx.couponRedemption.count({ where: { couponId: coupon.id, userId, status: 'APPLIED' } });
    if (customerUses >= coupon.perCustomerLimit) throw new BadRequestException('You have already used this coupon the maximum number of times.');
    const discountAmount = await this.calculateDiscount(coupon, subtotal);
    return { coupon, discountAmount };
  }

  async validateForCart(userId: string, input: Record<string, unknown>) {
    const cart = await this.prisma.cart.findUnique({
      where: { userId },
      include: { items: { include: { product: true } } },
    });
    if (!cart || !cart.items.length) throw new BadRequestException('Add products to your cart before applying a coupon.');
    let subtotal = new Prisma.Decimal(0);
    const now = new Date();
    for (const item of cart.items) {
      const p = item.product;
      if (p.status !== 'ACTIVE' || p.stock < item.quantity || (p.publishAt && p.publishAt > now)) throw new ConflictException(p.name + ' is not currently available.');
      const promoLive = p.promotionPrice != null && (!p.promotionStartsAt || p.promotionStartsAt <= now) && (!p.promotionEndsAt || p.promotionEndsAt > now);
      const flash = await this.prisma.flashSaleItem.findFirst({
        where: { productId: p.id, flashSale: { isActive: true, startsAt: { lte: now }, endsAt: { gt: now } } },
        select: { salePrice: true, quantityLimit: true, soldQuantity: true },
      });
      const flashLive = flash && flash.quantityLimit - flash.soldQuantity >= item.quantity && flash.salePrice.lt(p.price) && (!promoLive || flash.salePrice.lt(p.promotionPrice!));
      const price = flashLive ? flash!.salePrice : promoLive ? p.promotionPrice! : p.price;
      subtotal = subtotal.add(price.mul(item.quantity));
    }
    const result = await this.ensureUsable(this.prisma, userId, input.code, subtotal);
    return { valid: true, code: result.coupon.code, discountType: result.coupon.discountType, discountValue: result.coupon.discountValue, discountAmount: result.discountAmount, subtotal, estimatedTotal: subtotal.sub(result.discountAmount), message: 'Coupon applied. Final eligibility is checked again when you place the order.' };
  }

  async listAdmin() {
    return this.prisma.coupon.findMany({
      orderBy: { createdAt: 'desc' }, take: 200,
      include: { _count: { select: { redemptions: true } } },
    });
  }

  async create(adminId: string, input: Record<string, unknown>) {
    const code = this.normalizeCode(input.code);
    const discountType = input.discountType;
    if (!Object.values(CouponDiscountType).includes(discountType as CouponDiscountType)) throw new BadRequestException('Choose PERCENTAGE or FIXED_AMOUNT.');
    const discountValue = this.money(input.discountValue, 'discountValue');
    if (discountType === CouponDiscountType.PERCENTAGE && discountValue.gt(100)) throw new BadRequestException('Percentage discounts cannot exceed 100%.');
    const startsAt = this.parseDate(input.startsAt, 'startsAt');
    const endsAt = this.parseDate(input.endsAt, 'endsAt');
    if (endsAt <= startsAt) throw new BadRequestException('The coupon expiry must be after its start date.');
    const usageLimit = input.usageLimit == null || input.usageLimit === '' ? null : Number(input.usageLimit);
    const perCustomerLimit = input.perCustomerLimit == null ? 1 : Number(input.perCustomerLimit);
    if (usageLimit != null && (!Number.isSafeInteger(usageLimit) || usageLimit < 1)) throw new BadRequestException('usageLimit must be a positive whole number or empty.');
    if (!Number.isSafeInteger(perCustomerLimit) || perCustomerLimit < 1 || perCustomerLimit > 1000) throw new BadRequestException('perCustomerLimit must be between 1 and 1,000.');
    const maxDiscount = input.maxDiscount == null || input.maxDiscount === '' ? null : this.money(input.maxDiscount, 'maxDiscount');
    const minOrderValue = input.minOrderValue == null ? new Prisma.Decimal(0) : this.money(input.minOrderValue, 'minOrderValue', true);
    if (typeof input.isActive !== 'boolean') throw new BadRequestException('isActive must be true or false.');
    try {
      return await this.prisma.coupon.create({ data: {
        id: randomBytes(12).toString('hex'), code, description: typeof input.description === 'string' ? input.description.trim().slice(0,300) || null : null,
        discountType: discountType as CouponDiscountType, discountValue, maxDiscount, minOrderValue,
        usageLimit, perCustomerLimit, startsAt, endsAt, isActive: input.isActive, createdById: adminId,
      } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('That coupon code already exists.');
      throw error;
    }
  }

  async update(adminId: string, id: string, input: Record<string, unknown>) {
    const current = await this.prisma.coupon.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('Coupon not found.');
    const data: Prisma.CouponUpdateInput = { updatedById: adminId };
    if (input.description !== undefined) {
      if (typeof input.description !== 'string') throw new BadRequestException('description must be text.');
      data.description = input.description.trim().slice(0,300) || null;
    }
    if (input.isActive !== undefined) {
      if (typeof input.isActive !== 'boolean') throw new BadRequestException('isActive must be true or false.');
      data.isActive = input.isActive;
    }
    const startsAt = input.startsAt !== undefined ? this.parseDate(input.startsAt, 'startsAt') : current.startsAt;
    const endsAt = input.endsAt !== undefined ? this.parseDate(input.endsAt, 'endsAt') : current.endsAt;
    if (input.startsAt !== undefined) data.startsAt = startsAt;
    if (input.endsAt !== undefined) data.endsAt = endsAt;
    if (endsAt <= startsAt) throw new BadRequestException('The coupon expiry must be after its start date.');
    if (input.usageLimit !== undefined) {
      const limit = input.usageLimit == null || input.usageLimit === '' ? null : Number(input.usageLimit);
      if (limit != null && (!Number.isSafeInteger(limit) || limit < current.usedCount || limit < 1)) throw new BadRequestException('usageLimit cannot be lower than the number of existing redemptions.');
      data.usageLimit = limit;
    }
    if (input.perCustomerLimit !== undefined) {
      const limit = Number(input.perCustomerLimit);
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) throw new BadRequestException('perCustomerLimit must be between 1 and 1,000.');
      data.perCustomerLimit = limit;
    }
    if (input.minOrderValue !== undefined) data.minOrderValue = this.money(input.minOrderValue, 'minOrderValue', true);
    if (input.maxDiscount !== undefined) data.maxDiscount = input.maxDiscount == null || input.maxDiscount === '' ? null : this.money(input.maxDiscount, 'maxDiscount');
    if (input.discountValue !== undefined) {
      const value = this.money(input.discountValue, 'discountValue');
      if ((current.discountType === CouponDiscountType.PERCENTAGE) && value.gt(100)) throw new BadRequestException('Percentage discounts cannot exceed 100%.');
      data.discountValue = value;
    }
    return this.prisma.coupon.update({ where: { id }, data });
  }

  async listRedemptions(id: string) {
    const coupon = await this.prisma.coupon.findUnique({ where: { id }, select: { id: true } });
    if (!coupon) throw new NotFoundException('Coupon not found.');
    return this.prisma.couponRedemption.findMany({
      where: { couponId: id }, orderBy: { createdAt: 'desc' }, take: 200,
      select: { id: true, discountAmount: true, status: true, createdAt: true, order: { select: { id: true, orderNumber: true, status: true, total: true } }, user: { select: { id: true, firstName: true, lastName: true, email: true } } },
    });
  }

  async reserveForOrder(tx: Prisma.TransactionClient, userId: string, codeInput: unknown, subtotal: Prisma.Decimal) {
    const { coupon, discountAmount } = await this.ensureUsable(tx, userId, codeInput, subtotal);
    const reserved = await tx.coupon.updateMany({
      where: { id: coupon.id, isActive: true, startsAt: { lte: new Date() }, endsAt: { gt: new Date() }, ...(coupon.usageLimit == null ? {} : { usedCount: { lt: coupon.usageLimit } }) },
      data: { usedCount: { increment: 1 } },
    });
    if (reserved.count !== 1) throw new ConflictException('This coupon was just fully redeemed. Try another code.');
    return { coupon, discountAmount };
  }
}
