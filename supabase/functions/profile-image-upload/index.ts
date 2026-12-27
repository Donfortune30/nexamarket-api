import { createClient } from "npm:@supabase/supabase-js@2.49.1";

const API_BASE = "https://nexamarket-api.onrender.com/api/v1";
const BUCKET = "product-images";
const MAX_BYTES = 5 * 1024 * 1024;
const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ message: "Method not allowed." }, 405);
  const authorization = req.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return json({ message: "Authentication required." }, 401);

  try {
    const response = await fetch(`${API_BASE}/auth/me`, {
      headers: { Authorization: authorization },
    });
    if (response.status === 401) return json({ message: "Your session has expired. Sign in again." }, 401);
    if (!response.ok) return json({ message: "Unable to verify your account permissions." }, 403);
    const profile = await response.json();
    if (!profile.id || !["CUSTOMER", "VENDOR"].includes(profile.role) || profile.isActive !== true) {
      return json({ message: "An active customer or seller account is required." }, 403);
    }

    const body = await req.json();
    const contentType = typeof body.contentType === "string" ? body.contentType : "";
    const size = Number(body.size);
    const extension = EXTENSIONS[contentType];
    if (!extension) return json({ message: "Choose a JPG, PNG, WebP or AVIF image." }, 400);
    if (!Number.isSafeInteger(size) || size < 1 || size > MAX_BYTES) {
      return json({ message: "Profile photos must be 5 MB or smaller." }, 400);
    }

    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    if (!serviceKey || !supabaseUrl) return json({ message: "Image storage is not configured." }, 503);

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const path = `profiles/${profile.id}/${crypto.randomUUID()}.${extension}`;
    const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(path);
    if (error || !data) return json({ message: "Unable to prepare your profile photo. Please try again." }, 503);

    const { data: publicData } = admin.storage.from(BUCKET).getPublicUrl(path);
    return json({ signedUrl: data.signedUrl, token: data.token, path, publicUrl: publicData.publicUrl });
  } catch {
    return json({ message: "Unable to prepare your profile photo. Please try again." }, 500);
  }
});
