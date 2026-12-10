const utf8 = new TextEncoder();
export const canvasOrigin = "https://uintah.instructure.com";
export const consumerKey = "uintah-questacademy";
const encode = (s: string) =>
  encodeURIComponent(s).replace(
    /[!'()*]/g,
    (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase(),
  );
const base64 = (b: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(b)));
export const escapeXml = (s: string) =>
  s.replace(
    /[<>&"']/g,
    (c) =>
      ({
        "<": "&lt;",
        ">": "&gt;",
        "&": "&amp;",
        "'": "&apos;",
        '"': "&quot;",
      })[c]!,
  );
async function key(secret: string) {
  return crypto.subtle.importKey(
    "raw",
    utf8.encode(encode(secret) + "&"),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign", "verify"],
  );
}
export function signatureBase(url: URL, fields: URLSearchParams) {
  const values = [...url.searchParams, ...fields]
    .filter(([k]) => k !== "oauth_signature")
    .map(([k, v]) => [encode(k), encode(v)]);
  values.sort((a, b) =>
    a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0,
  );
  return utf8.encode(
    [
      "POST",
      url.origin + url.pathname,
      values.map((v) => v.join("=")).join("&"),
    ]
      .map(encode)
      .join("&"),
  );
}
export async function verifyLaunch(
  url: URL,
  fields: URLSearchParams,
  secret: string,
  now = Date.now(),
) {
  const ts = fields.get("oauth_timestamp") || "";
  if (
    url.search ||
    new Set(fields.keys()).size !== [...fields].length ||
    !/^\d+$/.test(ts) ||
    Math.abs(Number(ts) - now / 1000) > 300 ||
    !fields.get("oauth_nonce") ||
    fields.get("oauth_consumer_key") !== consumerKey ||
    fields.get("oauth_signature_method") !== "HMAC-SHA1" ||
    fields.get("lti_message_type") !== "basic-lti-launch-request" ||
    fields.get("lti_version") !== "LTI-1p0"
  )
    return false;
  try {
    return await crypto.subtle.verify(
      "HMAC",
      await key(secret),
      Uint8Array.from(atob(fields.get("oauth_signature") || ""), (c) =>
        c.charCodeAt(0),
      ),
      signatureBase(url, fields),
    );
  } catch {
    return false;
  }
}
export function validOutcome(raw: string) {
  try {
    const u = new URL(raw);
    return (
      u.origin === canvasOrigin &&
      !u.username &&
      !u.password &&
      !u.hash &&
      /^\/api\/lti\/v1\/tools\/(?:\d+\/)?grade_passback$/.test(u.pathname)
    );
  } catch {
    return false;
  }
}
export async function sendVictory(
  endpoint: string,
  sourced: string,
  secret: string,
  transport: typeof fetch = fetch,
) {
  if (!validOutcome(endpoint)) return false;
  const id = crypto.randomUUID();
  const xml =
    '<?xml version="1.0"?><imsx_POXEnvelopeRequest xmlns="http://www.imsglobal.org/services/ltiv1p1/xsd/imsoms_v1p0"><imsx_POXHeader><imsx_POXRequestHeaderInfo><imsx_version>V1.0</imsx_version><imsx_messageIdentifier>' +
    id +
    "</imsx_messageIdentifier></imsx_POXRequestHeaderInfo></imsx_POXHeader><imsx_POXBody><replaceResultRequest><resultRecord><sourcedGUID><sourcedId>" +
    escapeXml(sourced) +
    "</sourcedId></sourcedGUID><result><resultScore><language>en</language><textString>1.0</textString></resultScore></result></resultRecord></replaceResultRequest></imsx_POXBody></imsx_POXEnvelopeRequest>";
  const fields = new URLSearchParams({
    oauth_consumer_key: consumerKey,
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: String(Math.floor(Date.now() / 1000)),
    oauth_nonce: id,
    oauth_version: "1.0",
    oauth_body_hash: base64(
      await crypto.subtle.digest("SHA-1", utf8.encode(xml)),
    ),
  });
  fields.set(
    "oauth_signature",
    base64(
      await crypto.subtle.sign(
        "HMAC",
        await key(secret),
        signatureBase(new URL(endpoint), fields),
      ),
    ),
  );
  const r = await transport(endpoint, {
    method: "POST",
    headers: {
      Authorization:
        "OAuth " +
        [...fields]
          .map(([k, v]) => encode(k) + '="' + encode(v) + '"')
          .join(", "),
      "Content-Type": "application/xml",
    },
    body: xml,
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  return (
    r.ok && /<(?:[\w-]+:)?imsx_codeMajor>\s*success\s*</i.test(await r.text())
  );
}
