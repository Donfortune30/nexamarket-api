import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  private slugify(name: string) {
    return name.trim().toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
  }

  async create(dto: { name: string; parentId?: string }) {
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('Category name is required.');
    if (dto.parentId) {
      const parent = await this.prisma.category.findUnique({ where: { id: dto.parentId }, select: { id: true } });
      if (!parent) throw new BadRequestException('Selected parent category does not exist.');
    }
    const slug = this.slugify(name);
    try {
      return await this.prisma.category.create({ data: { name, slug, parentId: dto.parentId || null } });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') throw new ConflictException('A category with this name already exists.');
      throw error;
    }
  }

  async update(id: string, dto: { name?: string; parentId?: string | null }) {
    const current = await this.prisma.category.findUnique({ where: { id }, select: { id: true, parentId: true } });
    if (!current) throw new NotFoundException('Category not found.');
    if (dto.parentId === id) throw new BadRequestException('A category cannot be its own parent.');
    if (dto.parentId) {
      const parent = await this.prisma.category.findUnique({ where: { id: dto.parentId }, select: { id: true, parentId: true } });
      if (!parent) throw new BadRequestException('Selected parent category does not exist.');
      if (parent.parentId === id) throw new BadRequestException('A category cannot be moved beneath its own subcategory.');
    }
    const name = dto.name?.trim();
    if (dto.name !== undefined && !name) throw new BadRequestException('Category name cannot be empty.');
    try {
      return await this.prisma.category.update({ where: { id }, data: {
        ...(name ? { name, slug: this.slugify(name) } : {}),
        ...(dto.parentId !== undefined ? { parentId: dto.parentId || null } : {}),
      }});
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') throw new ConflictException('A category with this name already exists.');
      throw error;
    }
  }

  async remove(id: string) {
    const category = await this.prisma.category.findUnique({ where: { id }, select: { id: true } });
    if (!category) throw new NotFoundException('Category not found.');
    const [products, children] = await Promise.all([
      this.prisma.product.count({ where: { categoryId: id } }),
      this.prisma.category.count({ where: { parentId: id } }),
    ]);
    if (products || children) throw new ConflictException('Move or reassign its products and subcategories before deleting this category.');
    await this.prisma.category.delete({ where: { id } });
    return { message: 'Category deleted.' };
  }
}
