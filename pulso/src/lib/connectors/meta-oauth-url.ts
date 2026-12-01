import { GRAPH_VERSION, META_SCOPES } from "./meta";

export function metaAuthUrl(redirectUri: string, state: string) {
  // Apps com "Login do Facebook para Empresas" usam uma configuração (config_id) no lugar da lista de permissões.
  const configId = process.env.META_CONFIG_ID?.trim();
  const p = new URLSearchParams({
    client_id: process.env.META_APP_ID!,
    redirect_uri: redirectUri,
    state,
    response_type: "code",
    ...(configId ? { config_id: configId, override_default_response_type: "true" } : { scope: META_SCOPES.join(",") }),
  });
  return `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth?${p}`;
}

