-- Public marketplace data is served through the authenticated API and the
-- server-side catalogue function. Direct Data API table access is not used.
-- RLS remains enabled; removing grants provides a second, explicit boundary.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;

-- Prisma migrations create objects as postgres. Prevent future tables and
-- sequences from inheriting Supabase's broad default grants.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM anon, authenticated;
