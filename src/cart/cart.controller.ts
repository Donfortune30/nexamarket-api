import { Body, Controller, Delete, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { IsInt, IsString, Max, MaxLength, Min } from 'class-validator';
import { CartService } from './cart.service';

class AddCartItemDto {
  @IsString()
  @MaxLength(100)
  productId!: string;

  @IsInt()
  @Min(1)
  @Max(99)
  quantity!: number;
}

class UpdateCartItemDto {
  @IsInt()
  @Min(1)
  @Max(99)
  quantity!: number;
}

type AuthenticatedRequest = { user: { id: string } };

@Controller('cart')
@Roles(UserRole.CUSTOMER)
export class CartController {
  constructor(private readonly cart: CartService) {}

  @Get()
  get(@Req() request: AuthenticatedRequest) {
    return this.cart.get(request.user.id);
  }

  @Post('items')
  add(@Req() request: AuthenticatedRequest, @Body() dto: AddCartItemDto) {
    return this.cart.add(request.user.id, dto.productId, dto.quantity);
  }

  @Patch('items/:productId')
  update(@Req() request: AuthenticatedRequest, @Param('productId') productId: string, @Body() dto: UpdateCartItemDto) {
    return this.cart.update(request.user.id, productId, dto.quantity);
  }

  @Delete('items/:productId')
  remove(@Req() request: AuthenticatedRequest, @Param('productId') productId: string) {
    return this.cart.remove(request.user.id, productId);
  }

  @Delete()
  clear(@Req() request: AuthenticatedRequest) {
    return this.cart.clear(request.user.id);
  }
}
