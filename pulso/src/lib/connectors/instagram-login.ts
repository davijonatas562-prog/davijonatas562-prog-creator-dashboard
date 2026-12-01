import { fetchJson } from "./http";
import { ConnectorError } from "./types";

/**
 * "API do Instagram com login do Instagram": conecta contas profissionais
 * (Empresa ou Criador) SEM precisar de Página do Facebook.
 * Usa o "ID do app do Instagram" e a "chave secreta do app do Instagram",
 * que ficam no caso de uso do Instagram no painel da Meta.
 */
export const IG_GRAPH_VERSION = process.env.META_GRAPH_VERSION || "v23.0";
export const IG_GRAPH = `https://graph.instagram.com/${IG_GRAPH_VERSION}`;
export const IG_SCOPES = ["instagram_business_basic", "instagram_business_manage_comments"];

export function isInstagramLoginConfigured() {
  return Boolean(process.env.INSTAGRAM_APP_ID && process.env.INSTAGRAM_APP_SECRET);
}

export function instagramAuthUrl(redirectUri: string, state: string) {
  const p = new URLSearchParams({
    client_id: process.env.INSTAGRAM_APP_ID!,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: IG_SCOPES.join(","),
    state,
  });
  return `https://www.instagram.com/oauth/authorize?${p}`;
}

export interface IgToken {
  token: string;
  expiresAt: string; // ISO
}

export interface IgAccount {
  profileId: string;
  igUserId: string;
  username: string;
}

type ShortTokenRes = { access_token?: string; user_id?: string | number; data?: { access_token: string; user_id: string | number }[]; error_message?: string; error?: { message?: string } };
type LongTokenRes = { access_token?: string; expires_in?: number; error?: { message?: string } };

/** Troca o código por um token de longa duração (60 dias) e lê a conta autorizada. */
export async function exchangeInstagramCode(code: string, redirectUri: string): Promise<{ account: { igUserId: string; username: string; accountType: string | null }; token: IgToken }> {
  const body = new URLSearchParams({
    client_id: process.env.INSTAGRAM_APP_ID!,
    client_secret: process.env.INSTAGRAM_APP_SECRET!,
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
    code,
  });
  const short = await fetchJson<ShortTokenRes>("https://api.instagram.com/oauth/access_token", {
    method: "POST",
    body,
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
  });
  const shortToken = short.access_token ?? short.data?.[0]?.access_token;
  if (!shortToken) throw new ConnectorError(short.error_message ?? short.error?.message ?? "O Instagram não devolveu o token.");

  const long = await fetchJson<LongTokenRes>(
    `https://graph.instagram.com/access_token?${new URLSearchParams({ grant_type: "ig_exchange_token", client_secret: process.env.INSTAGRAM_APP_SECRET!, access_token: shortToken })}`,
  );
  const token = long.access_token ?? shortToken;
  const expiresIn = long.expires_in ?? 3600;

  const me = await fetchJson<{ user_id?: string; id?: string; username?: string; account_type?: string; error?: { message?: string } }>(
    `${IG_GRAPH}/me?${new URLSearchParams({ fields: "user_id,username,account_type", access_token: token })}`,
  );
  if (me.error || !(me.user_id ?? me.id)) throw new ConnectorError(me.error?.message ?? "Não foi possível ler a conta do Instagram.");
  return {
    account: { igUserId: String(me.user_id ?? me.id), username: me.username ?? "", accountType: me.account_type ?? null },
    token: { token, expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString() },
  };
}

/** Renova o token se faltar menos de 10 dias para vencer (o Instagram exige token com mais de 24 h). */
export async function refreshIfNeeded(t: IgToken): Promise<IgToken | null> {
  const left = new Date(t.expiresAt).getTime() - Date.now();
  if (left > 10 * 864e5) return null;
  if (left <= 0) throw new ConnectorError("A autorização do Instagram expirou. Reconecte a conta.");
  const r = await fetchJson<LongTokenRes>(`https://graph.instagram.com/refresh_access_token?${new URLSearchParams({ grant_type: "ig_refresh_token", access_token: t.token })}`);
  if (!r.access_token) return null;
  return { token: r.access_token, expiresAt: new Date(Date.now() + (r.expires_in ?? 5184000) * 1000).toISOString() };
}

export function igAccountsFromConfig(config: Record<string, unknown>): IgAccount[] {
  return Array.isArray(config.igAccounts) ? (config.igAccounts as IgAccount[]) : [];
}
