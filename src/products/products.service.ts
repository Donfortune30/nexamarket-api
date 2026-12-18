import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, ProductStatus, VendorStatus } from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';

const productRelations = {
  vendor: { select: { id: true, name: true, slug: true } },
  category: { select: { id: true, name: true, slug: true } },
} satisfies Prisma.ProductInclude;

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService) {}

  private pageOptions(query: Record<string, string | undefined>) {
    const pageValue = Number(query.page ?? 1);
    const limitValue = Number(query.limit ?? 20);
    const page = Number.isInteger(pageValue) && pageValue > 0 ? Math.min(pageValue, 100000) : 1;
    const limit = Number.isInteger(limitValue) && limitValue > 0 ? Math.min(limitValue, 50) : 20;
    return { page, limit, skip: (page - 1) * limit };
  }

  async listPublic(query: Record<string, string | undefined>) {
    const { page, limit, skip } = this.pageOptions(query);
    const where: Prisma.ProductWhereInput = {
      status: ProductStatus.ACTIVE,
      vendor: { status: VendorStatus.APPROVED },
    };
    const term = query.q?.trim().slice(0, 100);
    if (term) {
      where.OR = [
        { name: { contains: term, mode: 'insensitive' } },
        { description: { contains: term, mode: 'insensitive' } },
        { vendor: { name: { contains: term, mode: 'insensitive' } } },
      ];
    }
    if (query.category) {
      where.category = { slug: query.category };
    }

    let orderBy: Prisma.ProductOrderByWithRelationInput = { createdAt: 'desc' };
    if (query.sort === 'price_asc') orderBy = { price: 'asc' };
    if (query.sort === 'price_desc') orderBy = { price: 'desc' };
    if (query.sort && !['newest', 'price_asc', 'price_desc'].includes(query.sort)) {
      throw new BadRequestException('Invalid product sort order.');
    }

    const [items, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        orderBy,
        skip,
        take: limit,
        include: productRelations,
      }),
      this.prisma.product.count({ where }),
    ]);
    return { items, page, limit, total, pages: Math.ceil(total / limit) };
  }

  async getPublicById(id: string) {
    const product = await this.prisma.product.findFirst({
      where: {
        id,
        status: ProductStatus.ACTIVE,
        vendor: { status: VendorStatus.APPROVED },
      },
      include: productRelations,
    });
    if (!product) throw new NotFoundException('Product not found.');
    return product;
  }

  async listCategories() {
    return this.prisma.category.findMany({
      orderBy: { name: 'asc' },
      select: { id: true, name: true, slug: true, parentId: true },
    });
  }

  private async approvedVendor(ownerId: string) {
    const vendor = await this.prisma.vendor.findUnique({
      where: { ownerId },
      select: { id: true, status: true },
    });
    if (!vendor) throw new NotFoundException('Vendor account not found.');
    if (vendor.status !== VendorStatus.APPROVED) {
      throw new ForbiddenException('Your seller account must be approved before managing products.');
    }
    return vendor;
  }

  private async validateCategory(categoryId?: string) {
    if (!categoryId) return;
    const category = await this.prisma.category.findUnique({
      where: { id: categoryId },
      select: { id: true },
    });
    if (!category) throw new BadRequestException('Selected product category does not exist.');
  }

  async createForVendor(ownerId: string, dto: CreateProductDto) {
    const vendor = await this.approvedVendor(ownerId);
    await this.validateCategory(dto.categoryId);
    const baseSlug = dto.name
      .trim()
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 70);
    const slug = `${baseSlug || 'product'}-${randomBytes(3).toString('hex')}`;

    return this.prisma.product.create({
      data: {
        vendorId: vendor.id,
        name: dto.name.trim(),
        slug,
        description: dto.description?.trim() || null,
        categoryId: dto.categoryId || null,
        price: dto.price,
        stock: dto.stock,
        images: dto.images ?? [],
        status: dto.status === 'ACTIVE' ? ProductStatus.ACTIVE : ProductStatus.DRAFT,
      },
      include: productRelations,
    });
  }

  async listForVendor(ownerId: string, query: Record<string, string | undefined>) {
    const vendor = await this.approvedVendor(ownerId);
    const { page, limit, skip } = this.pageOptions(query);
    const where: Prisma.ProductWhereInput = { vendorId: vendor.id };
    if (query.status) {
      if (!Object.values(ProductStatus).includes(query.status as ProductStatus)) {
        throw new BadRequestException('Invalid product status.');
      }
      where.status = query.status as ProductStatus;
    }
    const [items, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip,
        take: limit,
        include: { category: { select: { id: true, name: true, slug: true } } },
      }),
      this.prisma.product.count({ where }),
    ]);
    return { items, page, limit, total, pages: Math.ceil(total / limit) };
  }

  async updateForVendor(ownerId: string, productId: string, dto: UpdateProductDto) {
    const vendor = await this.approvedVendor(ownerId);
    const existing = await this.prisma.product.findFirst({
      where: { id: productId, vendorId: vendor.id },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException('Product not found in your store.');
    await this.validateCategory(dto.categoryId);

    return this.prisma.product.update({
      where: { id: productId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description.trim() || null } : {}),
        ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId || null } : {}),
        ...(dto.price !== undefined ? { price: dto.price } : {}),
        ...(dto.stock !== undefined ? { stock: dto.stock } : {}),
        ...(dto.images !== undefined ? { images: dto.images } : {}),
        ...(dto.status !== undefined ? { status: dto.status as ProductStatus } : {}),
      },
      include: productRelations,
    });
  }

  async updateStock(ownerId: string, productId: string, stock: number) {
    const vendor = await this.approvedVendor(ownerId);
    const existing = await this.prisma.product.findFirst({
      where: { id: productId, vendorId: vendor.id },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException('Product not found in your store.');
    return this.prisma.product.update({
      where: { id: productId },
      data: { stock },
      select: { id: true, name: true, stock: true, updatedAt: true },
    });
  }

  async archiveForVendor(ownerId: string, productId: string) {
    const vendor = await this.approvedVendor(ownerId);
    const existing = await this.prisma.product.findFirst({
      where: { id: productId, vendorId: vendor.id },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException('Product not found in your store.');
    return this.prisma.product.update({
      where: { id: productId },
      data: { status: ProductStatus.ARCHIVED },
      select: { id: true, name: true, status: true, updatedAt: true },
    });
  }
}
