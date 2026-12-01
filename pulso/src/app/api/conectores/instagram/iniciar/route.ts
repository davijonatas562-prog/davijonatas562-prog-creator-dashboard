import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { randomBytes } from "node:crypto";
import { requireOrg, canEdit } from "@/lib/data/session";
import { listProfiles } from "@/lib/data/dashboard";
import { instagramAuthUrl, isInstagramLoginConfigured } from "@/lib/connectors/instagram-login";

/** Inicia o login direto do Instagram para um perfil monitorado (?perfil=ID). */
export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const back = (q: string) => NextResponse.redirect(new URL(`/painel/fontes?ig=${q}`, origin));
  const ctx = await requireOrg();
  if (!canEdit(ctx.org.role)) return back("permissao");
  if (!isInstagramLoginConfigured()) return back("config");
  const profileId = request.nextUrl.searchParams.get("perfil") ?? "";
  const profiles = await listProfiles(ctx.org.id);
  if (!profiles.some((p) => p.id === profileId)) return back("perfil");
  const state = randomBytes(24).toString("hex");
  (await cookies()).set("pulso_ig_state", `${state}.${ctx.org.id}.${profileId}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/conectores/instagram",
    maxAge: 600,
  });
  return NextResponse.redirect(instagramAuthUrl(`${origin}/api/conectores/instagram/retorno`, state));
}
