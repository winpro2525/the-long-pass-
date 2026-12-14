const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8"
};
const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: cors });
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map(value => value.toString(16).padStart(2, "0")).join("");

Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (request.method !== "POST") return json(405, { error: "method_not_allowed" });

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) {
    console.error("creator-comment: required_environment_missing");
    return json(503, { error: "service_unavailable" });
  }
  // The Edge gateway validates the public project key. Avoid comparing it to
  // a runtime env value that can differ between legacy anon and publishable keys.

  let payload: { item_id?: unknown; visitor_key?: unknown; author_name?: unknown; body?: unknown };
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json(400, { error: "invalid_json" });
    payload = parsed;
  } catch { return json(400, { error: "invalid_json" }); }

  const itemId = typeof payload.item_id === "string" ? payload.item_id : "";
  const visitorKey = typeof payload.visitor_key === "string" ? payload.visitor_key : "";
  const body = typeof payload.body === "string" ? payload.body.trim() : "";
  const authorName = typeof payload.author_name === "string" ? payload.author_name.trim() : "";
  if (!uuid.test(itemId) || !uuid.test(visitorKey) || body.length < 1 || body.length > 1000 || authorName.length > 50) {
    return json(400, { error: "invalid_comment" });
  }

  const address = request.headers.get("cf-connecting-ip")
    || request.headers.get("x-real-ip")
    || request.headers.get("x-forwarded-for")?.split(",")[0].trim();
  // Some proxies omit client-IP headers. Keep submissions available while
  // retaining a per-visitor rate-limit bucket without storing the raw key.
  const rateLimitIdentity = address ? `ip:${address}` : `visitor:${visitorKey}`;

  try {
    const key = await crypto.subtle.importKey(
      "raw", new TextEncoder().encode(serviceKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
    );
    const day = new Date().toISOString().slice(0, 10);
    const ipHash = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${rateLimitIdentity}|${day}`)));
    const response = await fetch(`${url}/rest/v1/rpc/creator_submit_comment`, {
      method: "POST",
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        p_item_id: itemId,
        p_visitor_key: visitorKey,
        p_author_name: authorName || null,
        p_body: body,
        p_ip_hash: ipHash
      })
    });
    if (!response.ok) {
      const failure = await response.json().catch(() => ({}));
      const limited = response.status === 429 || String(failure.message || "").includes("rate_limited");
      console.warn(`creator-comment: rejected status=${response.status}`);
      return json(limited ? 429 : 400, { error: limited ? "rate_limited" : "comment_rejected" });
    }
    return json(201, { ok: true });
  } catch (error) {
    console.error(`creator-comment: request_failed ${error instanceof Error ? error.name : "unknown"}`);
    return json(503, { error: "service_unavailable" });
  }
});
