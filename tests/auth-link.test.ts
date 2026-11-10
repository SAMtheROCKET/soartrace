import assert from "node:assert/strict";
import test from "node:test";
import { emailLinkTokens } from "../src/core/authLink";

test("email link accepts only the app callback and complete session tokens", () => {
  assert.deepEqual(
    emailLinkTokens(
      "soartrace://auth/callback#access_token=access&refresh_token=refresh&type=magiclink",
    ),
    { access_token: "access", refresh_token: "refresh" },
  );
  assert.equal(
    emailLinkTokens(
      "https://example.com/callback#access_token=a&refresh_token=b",
    ),
    null,
  );
  assert.equal(
    emailLinkTokens(
      "soartrace://other/callback#access_token=a&refresh_token=b",
    ),
    null,
  );
  assert.equal(
    emailLinkTokens("soartrace://auth/other#access_token=a&refresh_token=b"),
    null,
  );
  assert.throws(() =>
    emailLinkTokens("soartrace://auth/callback#access_token=a"),
  );
  assert.throws(() =>
    emailLinkTokens("soartrace://auth/callback#error=access_denied"),
  );
  assert.throws(() =>
    emailLinkTokens("soartrace://auth/callback?error=access_denied"),
  );
});
