import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  verifyLaunch,
  sendVictory,
  validOutcome,
} from "../../worker/lti/protocol";
const endpoint =
  "https://uintah.instructure.com/api/lti/v1/tools/23/grade_passback";
test("signed launch verifies independently; duplicate and stale fields fail", async () => {
  const url = new URL("https://tool.example/api/lti/launch");
  const p = new URLSearchParams({
    lti_message_type: "basic-lti-launch-request",
    lti_version: "LTI-1p0",
    oauth_consumer_key: "uintah-questacademy",
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: "1800000000",
    oauth_nonce: "one",
  });
  const normalized = [...p]
    .sort()
    .map(([k, v]) => k + "=" + v)
    .join("&");
  p.set(
    "oauth_signature",
    createHmac("sha1", "example&")
      .update(
        "POST&" +
          encodeURIComponent(url.href) +
          "&" +
          encodeURIComponent(normalized),
      )
      .digest("base64"),
  );
  assert.equal(await verifyLaunch(url, p, "example", 1800000000000), true);
  assert.equal(await verifyLaunch(url, p, "example", 1800000500000), false);
  p.append("oauth_nonce", "two");
  assert.equal(await verifyLaunch(url, p, "example", 1800000000000), false);
});
test("grade is exactly full credit and requires Canvas XML acknowledgement", async () => {
  assert.ok(validOutcome(endpoint));
  assert.ok(!validOutcome(endpoint.replace("uintah", "other")));
  const reply =
    (major: string): typeof fetch =>
    async (url, init) => {
      assert.equal(url, endpoint);
      assert.equal(init?.redirect, "error");
      assert.match(String(init?.body), /<textString>1.0<\/textString>/);
      assert.match(String(init?.body), /student&amp;one/);
      assert.match(
        new Headers(init?.headers).get("Authorization")!,
        /oauth_body_hash/,
      );
      return new Response("<imsx_codeMajor>" + major + "</imsx_codeMajor>");
    };
  assert.ok(
    await sendVictory(endpoint, "student&one", "test", reply("success")),
  );
  assert.ok(
    !(await sendVictory(endpoint, "student&one", "test", reply("failure"))),
  );
});
