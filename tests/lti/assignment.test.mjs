import { PGlite } from "@electric-sql/pglite";
import { neonConfig } from "@neondatabase/serverless";
import { getTableConfig } from "drizzle-orm/pg-core";
import { students } from "../../worker/db/schema.ts";
import { handleLti, deliverGrades } from "../../worker/lti/assignment.ts";
import { signatureBase } from "../../worker/lti/protocol.ts";
import { readFile } from "node:fs/promises";
import { createHmac } from "node:crypto";
import assert from "node:assert/strict";
const pg = new PGlite(),
  teacher = crypto.randomUUID(),
  student = crypto.randomUUID(),
  guild = crypto.randomUUID(),
  fight = crypto.randomUUID();
const columns = getTableConfig(students)
  .columns.map(
    (c) =>
      '"' +
      c.name +
      '" ' +
      c.getSQLType() +
      (c.name === "id" ? " primary key" : ""),
  )
  .join(",");
await pg.exec(
  "CREATE TABLE students(" +
    columns +
    "); CREATE TABLE teachers(id uuid primary key); CREATE TABLE guilds(id uuid primary key,teacher_id uuid,is_archived boolean,name text); CREATE TABLE fights(id uuid primary key,teacher_id uuid,title text); CREATE TABLE guild_fights(guild_id uuid,fight_id uuid); CREATE TABLE guild_memberships(guild_id uuid,student_id uuid); CREATE TABLE live_combat_sessions(session_id text primary key,fight_id uuid,teacher_id uuid,guild_id uuid,solo_student_id uuid,status text); CREATE TABLE app_sessions(id uuid default gen_random_uuid(),token_hash text,actor_type text,actor_id uuid,created_at timestamptz,expires_at timestamptz,revoked_at timestamptz); CREATE TABLE combat_results(student_id uuid,session_id text,fight_id uuid,victory boolean)",
);
await pg.exec(await readFile("migrations/canvas/001_assignments.sql", "utf8"));
await pg.exec(
  `insert into teachers values('${teacher}');insert into students(id) values('${student}');insert into guilds values('${guild}','${teacher}',false,'Sample guild'); insert into fights values('${fight}','${teacher}','Sample fight');insert into guild_fights values('${guild}','${fight}');insert into guild_memberships values('${guild}','${student}');insert into live_combat_sessions values('room','${fight}','${teacher}','${guild}',null,'active');`,
);
neonConfig.fetchFunction = async (_, init) => {
  const { query, params } = JSON.parse(init.body);
  const r = await pg.query(query, params, { rowMode: "array" });
  const rows = r.rows.map((row) =>
    row.map((v) =>
      v == null
        ? null
        : v instanceof Date
          ? v.toISOString()
          : typeof v === "boolean"
            ? v
              ? "t"
              : "f"
            : typeof v === "object"
              ? JSON.stringify(v)
              : String(v),
    ),
  );
  return Response.json({ fields: r.fields, rows });
};
const origin = "https://tool.example",
  env = {
    PUBLIC_ORIGIN: origin,
    DATABASE_URL: "postgresql://mock:mock@mock.example/db",
    SESSION_COOKIE_NAME: "qs",
    SESSION_SECRET: "fictional-test-session-secret-only",
    SESSION_TTL_SECONDS: "3600",
    QUEST_LTI_SECRET: "fixture",
  };
const login = async (req) =>
  Response.json({ id: req.url.includes("/teacher/") ? teacher : student });
const req = (path, p, cookie = "") =>
  handleLti(
    new Request(origin + "/api/lti/" + path, {
      method: "POST",
      headers: { origin, cookie },
      body: new URLSearchParams(p),
    }),
    env,
    login,
  );
async function start(role) {
  const p = new URLSearchParams({
    lti_version: "LTI-1p0",
    lti_message_type: "basic-lti-launch-request",
    oauth_nonce: crypto.randomUUID(),
    oauth_consumer_key: "uintah-questacademy",
    oauth_timestamp: String(Math.floor(Date.now() / 1000)),
    oauth_signature_method: "HMAC-SHA1",
    user_id: role,
    roles: role,
    context_id: "c",
    resource_link_id: "r",
    lis_outcome_service_url:
      "https://uintah.instructure.com/api/lti/v1/tools/23/grade_passback",
    lis_result_sourcedid: "opaque",
  });
  p.set(
    "oauth_signature",
    createHmac("sha1", "fixture&")
      .update(signatureBase(new URL(origin + "/api/lti/launch"), p))
      .digest("base64"),
  );
  const r = await req("launch", p);
  assert.equal(r.status, 200);
  const html = await r.text();
  return { html, token: html.match(/name="token" value="([^"]+)"/)[1] };
}
let a = await start("Instructor");
assert.match(a.html, /Teacher email/);
let res = await req("link", {
  token: a.token,
  login: "myaccount",
  password: "fixture",
});
assert.match(await res.text(), /Sample guild/);
res = await req("save", { token: a.token, guild, fight });
assert.match(await res.text(), /Assigned fight: Sample fight/);
a = await start("Learner");
res = await req("link", {
  token: a.token,
  login: "myaccount",
  password: "fixture",
});
assert.match(await res.text(), /target="_blank"/);
res = await req("play", { token: a.token });
assert.match(await res.text(), /character-select/);
await pg.query("UPDATE students SET character_class='warrior',gender='A'");
a = await start("Learner");
assert.match(a.html, /Launch Quest Academy/);
res = await req("play", { token: a.token });
assert.match(await res.text(), /fights\?canvas=1/);
const cookie = res.headers.get("set-cookie").split(";")[0],
  attempt = (await pg.query("SELECT id FROM quest_canvas.lti_attempts")).rows[0]
    .id;
res = await req("bind", { attempt, room: "room" }, cookie);
assert.equal(res.status, 204);
let sent = 0;
globalThis.fetch = async () => {
  sent++;
  return new Response("<imsx_codeMajor>success</imsx_codeMajor>");
};
await deliverGrades(env);
assert.equal(sent, 0);
await pg.query("INSERT INTO combat_results VALUES($1,'room',$2,true)", [
  student,
  fight,
]);
await deliverGrades(env);
await deliverGrades(env);
assert.equal(sent, 1);
res = await req("status", { attempt, room: "room" }, cookie);
assert.equal((await res.json()).state, "recorded");
console.log(
  "Passed teacher link and selection, student link and onboarding, returning launch, room binding, victory-only grade and duplicate delivery checks.",
);
await pg.close();
