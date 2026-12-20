-- The NestJS API connects with its database role and continues to use Prisma.
-- Supabase/PostgREST client roles receive no row access unless an explicit
-- policy is added; service-role operations continue to bypass RLS.
ALTER TABLE public."CustomerStatusHistory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."NewsletterSubscription" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."NewsletterSubscriptionEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ProductModerationHistory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ProductReview" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ProductReviewModerationHistory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ShippingRate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."StoreSettings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."SupportMessage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."SupportTicket" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."VendorStatusHistory" ENABLE ROW LEVEL SECURITY;
