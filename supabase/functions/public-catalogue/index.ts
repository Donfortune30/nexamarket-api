import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

function json(data: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Cache-Control": "public, max-age=15, s-maxage=30, stale-while-revalidate=120", ...extra },
  });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "GET") return json({ message: "Method not allowed." }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const secretKeysRaw = Deno.env.get("SUPABASE_SECRET_KEYS");
    const legacySecret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const secretKey = secretKeysRaw
      ? (JSON.parse(secretKeysRaw) as Record<string, string>).default
      : legacySecret;

    if (!supabaseUrl || !secretKey) {
      console.error("Catalogue function is missing its Supabase server configuration.");
      return json({ message: "Catalogue is temporarily unavailable." }, 503, { "Retry-After": "15" });
    }

    const supabase = createClient(supabaseUrl, secretKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const params = new URL(request.url).searchParams;
    const pageValue = Number(params.get("page") ?? 1);
    const limitValue = Number(params.get("limit") ?? 20);
    const page = Number.isInteger(pageValue) && pageValue > 0 ? Math.min(pageValue, 100000) : 1;
    const limit = Number.isInteger(limitValue) && limitValue > 0 ? Math.min(limitValue, 50) : 20;
    const offset = (page - 1) * limit;
    const search = (params.get("q") ?? "").trim().slice(0, 100);
    const category = (params.get("category") ?? "").trim().slice(0, 80);
    const sort = params.get("sort") ?? "newest";

    if (!["newest", "price_asc", "price_desc"].includes(sort)) {
      return json({ message: "Invalid product sort order." }, 400);
    }

    const select = category
      ? "id,name,slug,description,price,currency,stock,images,createdAt,vendor:Vendor!Product_vendorId_fkey!inner(id,name,slug),category:Category!Product_categoryId_fkey!inner(id,name,slug)"
      : "id,name,slug,description,price,currency,stock,images,createdAt,vendor:Vendor!Product_vendorId_fkey!inner(id,name,slug),category:Category!Product_categoryId_fkey(id,name,slug)";

    let query = supabase
      .from("Product")
      .select(select, { count: "exact" })
      .eq("status", "ACTIVE")
      .eq("vendor.status", "APPROVED");

    if (category) query = query.eq("category.slug", category);
    if (search) {
      const safeSearch = search.replace(/[,%()]/g, " ").replace(/\s+/g, " ").trim();
      if (safeSearch) query = query.or(`name.ilike.%${safeSearch}%,description.ilike.%${safeSearch}%`);
    }

    if (sort === "price_asc") query = query.order("price", { ascending: true });
    else if (sort === "price_desc") query = query.order("price", { ascending: false });
    else query = query.order("createdAt", { ascending: false });

    const { data, error, count } = await query.range(offset, offset + limit - 1);
    if (error) {
      console.error("Public catalogue database query failed:", error.code, error.message);
      return json({ message: "Catalogue is temporarily unavailable." }, 503, { "Retry-After": "15" });
    }

    return json({
      items: data ?? [],
      page,
      limit,
      total: count ?? 0,
      pages: Math.ceil((count ?? 0) / limit),
    });
  } catch (error) {
    console.error("Public catalogue handler failed:", error instanceof Error ? error.message : "Unknown error");
    return json({ message: "Catalogue is temporarily unavailable." }, 503, { "Retry-After": "15" });
  }
});
