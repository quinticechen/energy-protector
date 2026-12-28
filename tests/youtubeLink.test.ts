import { test } from "node:test";
import assert from "node:assert/strict";
import { buildAuthUrl, codeChallengeOf, exchangeCode, LinkError, randomToken, revokeToken } from "../supabase/functions/_shared/youtubeLink.ts";

const SCOPE = "https://www.googleapis.com/auth/youtube";
const options = { clientId: "id", clientSecret: "secret", code: "code", codeVerifier: "verifier", redirectUri: "https://app.test/youtube/callback" };

function answers(...bodies: unknown[]) {
  const requests: { url: string; init?: RequestInit }[] = [];
  const fetchFn = async (url: string, init?: RequestInit) => {
    requests.push({ url, init });
    return new Response(JSON.stringify(bodies.shift()));
  };
  return { requests, fetchFn };
}

test("the sign-in address asks for offline YouTube access and always for the account", () => {
  const params = new URL(buildAuthUrl({ clientId: "id", redirectUri: options.redirectUri, state: "s", codeChallenge: "c" })).searchParams;
  assert.equal(params.get("scope"), SCOPE);
  assert.equal(params.get("access_type"), "offline");
  assert.equal(params.get("prompt"), "consent select_account");
  assert.equal(params.get("state"), "s");
  assert.equal(params.get("code_challenge_method"), "S256");
});

test("PKCE challenge matches the example in RFC 7636", async () => {
  assert.equal(await codeChallengeOf("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  assert.match(randomToken(), /^[\w-]{43}$/);
  assert.notEqual(randomToken(), randomToken());
});

test("exchangeCode returns the token and its channel", async () => {
  const { requests, fetchFn } = answers({ refresh_token: "r", access_token: "a", scope: SCOPE }, { items: [{ id: "UC1", snippet: { title: "我的頻道" } }] });
  assert.deepEqual(await exchangeCode({ ...options, fetchFn }), { refreshToken: "r", channelId: "UC1", channelTitle: "我的頻道" });
  assert.equal(new URLSearchParams(requests[0].init?.body as string).get("code_verifier"), "verifier");
});

test("exchangeCode explains why an account cannot be linked", async () => {
  const cases: [string, unknown[]][] = [
    ["exchange_failed", [{ error: "invalid_grant" }]],
    ["scope_missing", [{ refresh_token: "r", access_token: "a", scope: "openid" }]],
    ["no_channel", [{ refresh_token: "r", access_token: "a", scope: SCOPE }, {}]],
  ];
  for (const [code, bodies] of cases) {
    const { fetchFn } = answers(...bodies);
    await assert.rejects(exchangeCode({ ...options, fetchFn }), (error) => error instanceof LinkError && error.code === code);
  }
});

test("revokeToken withdraws the permission; a token Google no longer knows is fine, other failures are not", async () => {
  const answer = (status: number, body: string) => async (url: string, init?: RequestInit) => {
    assert.equal(url, "https://oauth2.googleapis.com/revoke");
    assert.equal(init?.body, "token=a%2Fb");
    return new Response(body, { status });
  };
  await revokeToken("a/b", answer(200, "{}"));
  await revokeToken("a/b", answer(400, '{"error":"invalid_token"}'));
  for (const failing of [answer(400, '{"error":"invalid_request"}'), answer(503, "<html>")]) {
    await assert.rejects(revokeToken("a/b", failing), (error) => error instanceof LinkError && error.code === "revoke_failed");
  }
});
