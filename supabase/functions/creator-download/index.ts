const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
  "Content-Type": "application/json; charset=utf-8"
};
const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: cors });
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (request.method !== "POST") return json(405, { error: "method_not_allowed" });

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) {
    console.error("creator-download: required_environment_missing");
    return json(503, { error: "service_unavailable" });
  }
  // The Edge gateway validates the public project key; it is not an app secret.

  let payload: { item_id?: unknown; attachment_id?: unknown; visitor_key?: unknown };
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json(400, { error: "invalid_json" });
    payload = parsed;
  } catch { return json(400, { error: "invalid_json" }); }

  const itemId = typeof payload.item_id === "string" ? payload.item_id : "";
  const attachmentId = typeof payload.attachment_id === "string" ? payload.attachment_id : "";
  const visitorKey = typeof payload.visitor_key === "string" ? payload.visitor_key : "";
  if (!uuid.test(itemId) || !uuid.test(attachmentId) || !uuid.test(visitorKey)) {
    return json(400, { error: "invalid_request" });
  }

  const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
  const restUrl = (table: string, filters: Record<string, string>) => {
    const endpoint = new URL(`/rest/v1/${table}`, url);
    for (const [key, value] of Object.entries(filters)) endpoint.searchParams.set(key, value);
    return endpoint;
  };
  const getRows = async (table: string, filters: Record<string, string>) => {
    const response = await fetch(restUrl(table, filters), { headers });
    if (!response.ok) throw new Error(`rest_${table}_${response.status}`);
    return await response.json();
  };

  try {
    const [items, attachments, likes, comments] = await Promise.all([
      getRows("creator_items", { id: `eq.${itemId}`, is_published: "eq.true", select: "id", limit: "1" }),
      getRows("creator_attachments", { id: `eq.${attachmentId}`, item_id: `eq.${itemId}`, select: "id,storage_path,original_name", limit: "1" }),
      getRows("creator_likes", { item_id: `eq.${itemId}`, visitor_key: `eq.${visitorKey}`, select: "item_id", limit: "1" }),
      getRows("creator_comments", { item_id: `eq.${itemId}`, visitor_key: `eq.${visitorKey}`, select: "id", limit: "1" })
    ]);
    if (!items.length || !attachments.length) return json(404, { error: "attachment_not_found" });
    if (!likes.length || !comments.length) return json(403, { error: "like_and_comment_required" });

    const attachment = attachments[0] as { storage_path: string; original_name: string };
    const path = attachment.storage_path.split("/").map(encodeURIComponent).join("/");
    const signedResponse = await fetch(`${url}/storage/v1/object/sign/creator-attachments/${path}`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ expiresIn: 90 })
    });
    if (!signedResponse.ok) {
      console.error(`creator-download: signing_failed status=${signedResponse.status}`);
      return json(503, { error: "download_unavailable" });
    }
    const signed = await signedResponse.json();
    // Storage returns a path relative to /storage/v1, not the project root.
    const signedPath = String(signed.signedURL || "");
    if (!signedPath.startsWith("/object/sign/")) {
      console.error("creator-download: invalid_signed_path");
      return json(503, { error: "download_unavailable" });
    }
    const signedUrl = new URL(`${url}/storage/v1${signedPath}`);
    const downloadName = attachment.original_name.replace(/[\r\n"\\]/g, "_").slice(0, 240) || "download";
    signedUrl.searchParams.set("download", downloadName);
    return json(200, { download_url: signedUrl.href, expires_in: 90 });
  } catch (error) {
    console.error(`creator-download: request_failed ${error instanceof Error ? error.name : "unknown"}`);
    return json(503, { error: "service_unavailable" });
  }
});
