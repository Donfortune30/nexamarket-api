const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('new marketplace tables are protected by row level security', () => {
  const migration = fs.readFileSync(path.join(__dirname, '..', 'prisma/migrations/20261220170000_enable_rls_for_new_tables/migration.sql'), 'utf8');
  const expected = [
    'CustomerStatusHistory', 'NewsletterSubscription', 'NewsletterSubscriptionEvent',
    'ProductModerationHistory', 'ProductReview', 'ProductReviewModerationHistory',
    'ShippingRate', 'StoreSettings', 'SupportMessage', 'SupportTicket', 'VendorStatusHistory',
  ];
  for (const table of expected) {
    assert.match(migration, new RegExp('ALTER TABLE public\\."' + table + '" ENABLE ROW LEVEL SECURITY;'));
  }
});
