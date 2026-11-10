export const emailCallback = "soartrace://auth/callback";

export function emailLinkTokens(link: string) {
  let parsed: URL;
  try {
    parsed = new URL(link);
  } catch {
    return null;
  }
  if (
    parsed.protocol !== "soartrace:" ||
    parsed.hostname !== "auth" ||
    parsed.pathname !== "/callback" ||
    parsed.username ||
    parsed.password ||
    parsed.port
  )
    return null;
  const values = new URLSearchParams(parsed.hash.slice(1));
  if (values.has("error") || parsed.searchParams.has("error"))
    throw new Error("The sign-in link expired. Request a new email.");
  const access_token = values.get("access_token");
  const refresh_token = values.get("refresh_token");
  if (!access_token || !refresh_token)
    throw new Error("The sign-in link is incomplete. Request a new email.");
  return { access_token, refresh_token };
}
