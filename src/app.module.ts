import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from './auth/auth.module';
import { HealthController } from './health.controller';
import { PrismaModule } from './prisma/prisma.module';
import { VendorsModule } from './vendors/vendors.module';
import { ProductsModule } from './products/products.module';
import { WishlistModule } from './wishlist/wishlist.module';
import { CartModule } from './cart/cart.module';
import { OrdersModule } from './orders/orders.module';
import { AddressesModule } from './addresses/addresses.module';
import { NotificationsModule } from './notifications/notifications.module';
import { UsersModule } from './users/users.module';
import { SupportModule } from './support/support.module';
import { NewsletterModule } from './newsletter/newsletter.module';
import { StoreSettingsModule } from './store-settings/store-settings.module';
import { ShippingModule } from './shipping/shipping.module';
import { PaymentsModule } from './payments/payments.module';
import { MerchandisingModule } from './merchandising/merchandising.module';
import { PayoutsModule } from './payouts/payouts.module';
import { RenderEnvironmentModule } from './render-environment/render-environment.module';
import { RewardsModule } from './rewards/rewards.module';
import { AdminAnalyticsModule } from './admin-analytics/admin-analytics.module';
import { NexaMailAdminModule } from './nexamail-admin/nexamail-admin.module';
import { CouponsModule } from './coupons/coupons.module';
import { ScheduledPromotionsModule } from './scheduled-promotions/scheduled-promotions.module';
import { AssistantModule } from './assistant/assistant.module';
import { ProductImportsModule } from './product-imports/product-imports.module';
import { MarketplacePluginsModule } from './marketplace-plugins/marketplace-plugins.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    AuthModule,
    VendorsModule,
    ProductsModule,
    WishlistModule,
    CartModule,
    OrdersModule,
    AddressesModule,
    NotificationsModule,
    UsersModule,
    SupportModule,
    NewsletterModule,
    StoreSettingsModule,
    ShippingModule,
    PaymentsModule,
    MerchandisingModule,
    PayoutsModule,
    RenderEnvironmentModule,
    RewardsModule,
    AdminAnalyticsModule,
    NexaMailAdminModule,
    CouponsModule,
    ScheduledPromotionsModule,
    AssistantModule,
    ProductImportsModule,
    MarketplacePluginsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
