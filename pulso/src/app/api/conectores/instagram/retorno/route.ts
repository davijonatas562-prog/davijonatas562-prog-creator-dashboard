import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { timingSafeEqual } from "node:crypto";
import { requireOrg, canEdit } from "@/lib/data/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { exchangeInstagramCode, igAccountsFromConfig } from "@/lib/connectors/instagram-login";

export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const back = (q: string) => NextResponse.redirect(new URL(`/painel/fontes?ig=${q}`, url.origin));
  const jar = await cookies();
  const saved = jar.get("pulso_ig_state")?.value ?? "";
  jar.delete({ name: "pulso_ig_state", path: "/api/conectores/instagram" });

  const [state, orgId, profileId] = saved.split(".");
  const got = url.searchParams.get("state") ?? "";
  if (!state || state.length !== got.length || !timingSafeEqual(Buffer.from(state), Buffer.from(got))) return back("estado");
  if (url.searchParams.get("error")) return back("cancelado");
  // o Instagram às vezes acrescenta "#_" ao código
  const code = (url.searchParams.get("code") ?? "").replace(/#_$/, "");
  if (!code) return back("erro");

  const ctx = await requireOrg();
  if (ctx.org.id !== orgId || !canEdit(ctx.org.role)) return back("permissao");
  const admin = createAdminClient();
  if (!admin) return back("servicekey");

  try {
    const { account, token } = await exchangeInstagramCode(code, `${url.origin}/api/conectores/instagram/retorno`);
    const { data: conn } = await admin
      .from("social_connections")
      .select("id, config")
      .eq("organization_id", orgId)
      .eq("source_id", "instagram")
      .single();
    if (!conn) return back("erro");
    const { data: sec } = await admin.from("connection_secrets").select("secrets").eq("connection_id", conn.id).maybeSingle();
    const secrets = (sec?.secrets ?? {}) as Record<string, unknown>;
    const ig = { ...((secrets.ig ?? {}) as Record<string, unknown>), [account.igUserId]: token };
    const config = (conn.config ?? {}) as Record<string, unknown>;
    const igAccounts = [
      ...igAccountsFromConfig(config).filter((a) => a.profileId !== profileId && a.igUserId !== account.igUserId),
      { profileId, igUserId: account.igUserId, username: account.username },
    ];
    await admin.from("connection_secrets").upsert({ connection_id: conn.id, organization_id: orgId, secrets: { ...secrets, ig }, updated_at: new Date().toISOString() });
    await admin.from("social_connections").update({ config: { ...config, igAccounts }, status: "connected", last_error: null }).eq("id", conn.id);
    await admin.from("audit_logs").insert({
      organization_id: orgId,
      user_id: ctx.user.id,
      action: "connector.instagram_login_authorized",
      entity: "social_connections",
      metadata: { username: account.username },
    });
    return back(account.accountType === "PERSONAL" ? "pessoal" : "ok");
  } catch (e) {
    console.error("instagram oauth", e);
    return back("erro");
  }
}
