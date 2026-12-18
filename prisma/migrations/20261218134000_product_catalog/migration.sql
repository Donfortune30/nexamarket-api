INSERT INTO "Category" ("id", "name", "slug", "parentId")
VALUES
  ('cat-electronics', 'Electronics', 'electronics', NULL),
  ('cat-fashion', 'Fashion', 'fashion', NULL),
  ('cat-home-living', 'Home & Living', 'home-living', NULL),
  ('cat-beauty', 'Beauty & Personal Care', 'beauty-personal-care', NULL),
  ('cat-groceries', 'Groceries', 'groceries', NULL),
  ('cat-health', 'Health & Wellness', 'health-wellness', NULL),
  ('cat-sports', 'Sports & Outdoors', 'sports-outdoors', NULL),
  ('cat-baby-kids', 'Baby & Kids', 'baby-kids', NULL),
  ('cat-automotive', 'Automotive', 'automotive', NULL),
  ('cat-books', 'Books & Stationery', 'books-stationery', NULL)
ON CONFLICT ("slug") DO NOTHING;
