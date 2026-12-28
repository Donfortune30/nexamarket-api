import { Body, Controller, Delete, Get, Param, Post, Req } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { IsString, MaxLength } from 'class-validator';
import { WishlistService } from './wishlist.service';

class SaveWishlistItemDto {
  @IsString()
  @MaxLength(100)
  productId!: string;
}

type AuthenticatedRequest = { user: { id: string } };

@Controller('wishlist')
@Roles(UserRole.CUSTOMER)
export class WishlistController {
  constructor(private readonly wishlist: WishlistService) {}

  @Get()
  list(@Req() request: AuthenticatedRequest) {
    return this.wishlist.list(request.user.id);
  }

  @Get(':productId')
  status(@Req() request: AuthenticatedRequest, @Param('productId') productId: string) {
    return this.wishlist.status(request.user.id, productId);
  }

  @Post()
  save(@Req() request: AuthenticatedRequest, @Body() dto: SaveWishlistItemDto) {
    return this.wishlist.save(request.user.id, dto.productId);
  }

  @Delete(':productId')
  remove(@Req() request: AuthenticatedRequest, @Param('productId') productId: string) {
    return this.wishlist.remove(request.user.id, productId);
  }
}
