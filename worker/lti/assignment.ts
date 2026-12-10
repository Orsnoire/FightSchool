import { neon } from "@neondatabase/serverless";
import { createIdentityRepository } from "../db/repository";
import { authenticateSession, issueSession } from "../auth/session";
import { createOpaqueToken, hashToken } from "../auth/crypto";
import {
  canvasOrigin,
  escapeXml as e,
  validOutcome,
  verifyLaunch,
  sendVictory,
} from "./protocol";

interface Environment {
  DATABASE_URL: string;
  PUBLIC_ORIGIN: string;
  SESSION_COOKIE_NAME: string;
  SESSION_SECRET: string;
  SESSION_TTL_SECONDS: string;
  QUEST_LTI_SECRET?: string;
}
const prefix = "/api/lti";
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
function page(title: string, body: string, status = 200) {
  return new Response(
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
      e(title) +
      "</title><style>body{font:17px/1.55 system-ui;background:#18172d;color:#fbfbff}main{max-width:38rem;margin:5vh auto;padding:2rem;background:#262540;border-radius:1rem}label,button{display:block;margin:1rem 0}input,select,button{font:inherit;padding:.55rem}button{cursor:pointer}a{color:#ace}</style><main><small>QUEST ACADEMY</small><h1>" +
      e(title) +
      "</h1>" +
      body +
      "</main>",
    {
      status,
      headers: {
        "content-type": "text/html;charset=utf-8",
        "cache-control": "no-store",
        "referrer-policy": "same-origin",
        "content-security-policy":
          "frame-ancestors 'self' " +
          canvasOrigin +
          "; base-uri 'none'; form-action 'self'",
      },
    },
  );
}
const hidden = (k: string, v: string) =>
  '<input type="hidden" name="' + e(k) + '" value="' + e(v) + '">';
const form = (action: string, token: string, body: string, newTab = false) =>
  '<form method="post" action="' +
  prefix +
  "/" +
  action +
  '"' +
  (newTab ? ' target="_blank" rel="noopener"' : "") +
  ">" +
  hidden("token", token) +
  body +
  "</form>";
const config = (origin: string) =>
  new Response(
    '<?xml version="1.0"?><cartridge_basiclti_link xmlns="http://www.imsglobal.org/xsd/imslticc_v1p0" xmlns:blti="http://www.imsglobal.org/xsd/imsbasiclti_v1p0" xmlns:lticm="http://www.imsglobal.org/xsd/imslticm_v1p0"><blti:title>Quest Academy</blti:title><blti:description>Earn assignment credit for victory in a guild fight.</blti:description><blti:launch_url>' +
      e(origin) +
      prefix +
      '/launch</blti:launch_url><blti:custom><lticm:property name="quest_subject">$User.uuid</lticm:property></blti:custom><blti:extensions platform="canvas.instructure.com"><lticm:property name="privacy_level">anonymous</lticm:property></blti:extensions></cartridge_basiclti_link>',
    { headers: { "content-type": "application/xml" } },
  );
const loginForm = (role: string, t: string) =>
  form(
    "link",
    t,
    "<label>" +
      (role === "teacher" ? "Teacher email" : "Student nickname") +
      ' <input name="login" required autocomplete="username"></label><label>Password <input type="password" required name="password" autocomplete="current-password"></label><button>Link my Quest Academy account</button>',
  );
export async function handleLti(
  request: Request,
  env: Environment,
  dispatchLogin: (r: Request) => Promise<Response>,
) {
  const url = new URL(request.url),
    action = url.pathname.slice(prefix.length + 1);
  if (action === "config.xml" && request.method === "GET")
    return config(env.PUBLIC_ORIGIN);
  if (!env.QUEST_LTI_SECRET)
    return page(
      "Canvas integration unavailable",
      "The integration has not been configured.",
      503,
    );
  if (request.method !== "POST")
    return page(
      "Open your Canvas assignment",
      "Launch Quest Academy from Canvas.",
      405,
    );
  if (
    action !== "launch" &&
    request.headers.get("origin") !== env.PUBLIC_ORIGIN
  )
    return page("Invalid request", "Reopen the Canvas assignment.", 403);
  const text = await request.text();
  if (text.length > 65536)
    return page("Request too large", "Reopen the assignment.", 413);
  const p = new URLSearchParams(text),
    get = (k: string) => p.get(k) || "";
  const db = neon(env.DATABASE_URL),
    repository = createIdentityRepository(env.DATABASE_URL);
  const session = {
    cookieName: env.SESSION_COOKIE_NAME,
    secret: env.SESSION_SECRET,
    ttlSeconds: Number(env.SESSION_TTL_SECONDS),
  };
  if (action === "status") {
    const student = await authenticateSession(
      request,
      repository,
      session,
      "student",
    );
    if (!student || !uuid.test(get("attempt")))
      return new Response("Forbidden", { status: 403 });
    const [row] =
      await db`SELECT a.delivered FROM quest_canvas.lti_attempts a JOIN quest_canvas.lti_runs r ON r.attempt=a.id WHERE a.id=${get("attempt")} AND a.student=${student.actorId} AND r.session_id=${get("room")}`;
    return Response.json(
      { state: !row ? "unassigned" : row.delivered ? "recorded" : "pending" },
      { headers: { "cache-control": "no-store" } },
    );
  }
  if (action === "bind") {
    const student = await authenticateSession(
      request,
      repository,
      session,
      "student",
    );
    if (!student || !uuid.test(get("attempt")))
      return new Response("Forbidden", { status: 403 });
    const rows = await db`INSERT INTO quest_canvas.lti_runs(attempt,session_id)
      SELECT a.id,r.session_id FROM quest_canvas.lti_attempts a JOIN quest_canvas.lti_assignments assignment ON assignment.resource=a.resource AND assignment.guild=a.guild AND assignment.fight=a.fight
      JOIN live_combat_sessions r ON r.fight_id=a.fight AND r.teacher_id=assignment.teacher
      JOIN guild_memberships m ON m.guild_id=a.guild AND m.student_id=a.student
      WHERE a.id=${get("attempt")} AND a.student=${student.actorId} AND r.session_id=${get("room")}
      AND (r.guild_id=a.guild OR (r.guild_id IS NULL AND r.solo_student_id IS NULL))
      AND r.status IN ('waiting','active') ON CONFLICT(attempt,session_id) DO UPDATE SET attempt=EXCLUDED.attempt RETURNING attempt`;
    return new Response(null, { status: rows.length ? 204 : 409 });
  }
  let token = get("token");
  if (action === "launch") {
    if (
      !(await verifyLaunch(
        new URL(env.PUBLIC_ORIGIN + prefix + "/launch"),
        p,
        env.QUEST_LTI_SECRET,
      ))
    )
      return page(
        "Invalid Canvas launch",
        "Open the assignment in Canvas.",
        403,
      );
    const customSubject = get("custom_quest_subject");
    const identity =
      get("user_id") ||
      (/^[A-Za-z0-9_-]{16,128}$/.test(customSubject) ? customSubject : "");
    const roles = get("roles")
      .split(",")
      .map((x) => x.trim().split(/[:/#]/).pop());
    const role = roles.includes("Instructor")
      ? "teacher"
      : roles.includes("Learner")
        ? "student"
        : null;
    if (!role || !get("context_id") || !get("resource_link_id") || !identity)
      return page(
        "Incomplete Canvas identity",
        "A course role, assignment and stable Canvas user identifier are required.",
        400,
      );
    token = createOpaqueToken();
    await db`DELETE FROM quest_canvas.lti_launches WHERE expires < now() - interval '15 minutes'`;
    const subject = await hashToken(JSON.stringify([canvasOrigin, identity]));
    const resource = await hashToken(
      JSON.stringify([
        canvasOrigin,
        get("context_id"),
        get("resource_link_id"),
      ]),
    );
    const rows =
      await db`INSERT INTO quest_canvas.lti_launches(token,nonce,role,subject,resource,endpoint,sourced) VALUES(${await hashToken(token)},${get("oauth_nonce")},${role},${subject},${resource},${get("lis_outcome_service_url")},${get("lis_result_sourcedid") || get("lis_result_sourced_id")}) ON CONFLICT DO NOTHING RETURNING nonce`;
    if (!rows.length)
      return page("Launch already used", "Reopen the Canvas assignment.", 409);
  }
  const hashed = await hashToken(token);
  const [launch] =
    await db`SELECT l.*,k.actor FROM quest_canvas.lti_launches l LEFT JOIN quest_canvas.lti_links k USING(subject,role) WHERE token=${hashed} AND expires>now()`;
  if (!launch)
    return page("Launch expired", "Reopen the assignment from Canvas.", 403);
  const role = launch.role === "teacher" ? "teacher" : "student";
  if (action === "link" && !launch.actor) {
    const headers = new Headers({
      "content-type": "application/json",
      origin: env.PUBLIC_ORIGIN,
    });
    const ip = request.headers.get("cf-connecting-ip");
    if (ip) headers.set("cf-connecting-ip", ip);
    const login = await dispatchLogin(
      new Request(env.PUBLIC_ORIGIN + "/api/" + role + "/login", {
        method: "POST",
        headers,
        body: JSON.stringify({
          [role === "student" ? "nickname" : "email"]: get("login"),
          password: get("password"),
        }),
      }),
    );
    if (!login.ok)
      return page("Could not sign in", loginForm(role, token), login.status);
    const account = (await login.json()) as { id: string };
    const [linked] =
      await db`INSERT INTO quest_canvas.lti_links(subject,role,actor) VALUES(${launch.subject},${role},${account.id}) ON CONFLICT DO NOTHING RETURNING actor`;
    if (!linked)
      return page(
        "Account already linked",
        "Reopen the assignment or choose the matching Quest Academy account.",
        409,
      );
    launch.actor = linked.actor;
  }
  if (!launch.actor)
    return page("Sign in to Quest Academy", loginForm(role, token));
  if (role === "teacher") {
    if (action === "save") {
      const rows =
        await db`INSERT INTO quest_canvas.lti_assignments(resource,teacher,guild,fight)
        SELECT ${launch.resource},g.teacher_id,g.id,f.id FROM guilds g JOIN guild_fights gf ON gf.guild_id=g.id JOIN fights f ON f.id=gf.fight_id
        WHERE g.teacher_id=${launch.actor} AND f.teacher_id=g.teacher_id AND NOT g.is_archived AND g.id::text=${get("guild")} AND f.id::text=${get("fight")}
        ON CONFLICT(resource) DO UPDATE SET guild=EXCLUDED.guild,fight=EXCLUDED.fight WHERE lti_assignments.teacher=EXCLUDED.teacher AND ((lti_assignments.guild,lti_assignments.fight)=(EXCLUDED.guild,EXCLUDED.fight)
        OR NOT EXISTS(SELECT 1 FROM quest_canvas.lti_attempts WHERE resource=EXCLUDED.resource)) RETURNING resource`;
      if (!rows.length)
        return page(
          "Unable to assign fight",
          "Choose a current guild and one of its fights. Once students start the assignment, use a new Canvas assignment to change fights.",
          409,
        );
    }
    const guilds =
      await db`SELECT id,name FROM guilds WHERE teacher_id=${launch.actor} AND NOT is_archived ORDER BY name`;
    const [saved] =
      await db`SELECT a.guild,a.fight,f.title FROM quest_canvas.lti_assignments a JOIN fights f ON f.id=a.fight WHERE resource=${launch.resource}`;
    const guild = get("guild") || saved?.guild || guilds[0]?.id;
    const fights = guild
      ? await db`SELECT f.id,f.title FROM fights f JOIN guild_fights gf ON gf.fight_id=f.id JOIN guilds g ON gf.guild_id=g.id WHERE g.id::text=${guild} AND g.teacher_id=${launch.actor} AND NOT g.is_archived ORDER BY f.title`
      : [];
    const option = (id: string, label: string, selected: string) =>
      '<option value="' +
      e(id) +
      '" ' +
      (id === selected ? "selected" : "") +
      ">" +
      e(label) +
      "</option>";
    return page(
      "Choose the assignment fight",
      (saved ? "<p>Assigned fight: " + e(saved.title) + "</p>" : "") +
        (guilds.length
          ? form(
              "guild",
              token,
              '<label>Guild <select name="guild">' +
                guilds.map((g) => option(g.id, g.name, guild)).join("") +
                "</select></label><button>Show guild fights</button>",
            )
          : "<p>You have no current guilds.</p>") +
        (fights.length
          ? form(
              "save",
              token,
              hidden("guild", guild) +
                '<label>Fight <select name="fight">' +
                fights
                  .map((f) => option(f.id, f.title, saved?.fight))
                  .join("") +
                "</select></label><button>Save assignment fight</button>",
            )
          : "<p>This guild has no assigned fights.</p>"),
    );
  }
  const [assignment] =
    await db`SELECT a.*,f.title FROM quest_canvas.lti_assignments a JOIN fights f ON f.id=a.fight JOIN guild_fights gf ON gf.guild_id=a.guild AND gf.fight_id=a.fight JOIN guilds g ON g.id=a.guild AND NOT g.is_archived WHERE a.resource=${launch.resource}`;
  if (!assignment)
    return page(
      "No fight assigned",
      "Your teacher needs to select a guild fight for this assignment.",
    );
  if (!validOutcome(launch.endpoint) || !launch.sourced)
    return page(
      "Graded assignment required",
      "Open the graded External Tool assignment in Canvas.",
    );
  if (action !== "play")
    return page(
      assignment.title,
      form(
        "play",
        token,
        "<button>Launch Quest Academy in a new tab</button>",
        true,
      ),
    );
  const used =
    await db`UPDATE quest_canvas.lti_launches SET expires=now() WHERE token=${hashed} AND expires>now() RETURNING subject`;
  if (!used.length)
    return page("Launch expired", "Reopen your Canvas assignment.", 409);
  const [attempt] =
    await db`INSERT INTO quest_canvas.lti_attempts(resource,student,guild,fight,endpoint,sourced) VALUES(${launch.resource},${launch.actor},${assignment.guild},${assignment.fight},${launch.endpoint},${launch.sourced})
    ON CONFLICT(resource,student) DO UPDATE SET endpoint=EXCLUDED.endpoint,sourced=EXCLUDED.sourced WHERE lti_attempts.guild=EXCLUDED.guild AND lti_attempts.fight=EXCLUDED.fight RETURNING id`;
  if (!attempt)
    return page(
      "Assignment changed",
      "Ask your teacher to create a new Canvas assignment for a different fight.",
      409,
    );
  const student = await repository.findStudentById(launch.actor);
  if (!student)
    return page("Account unavailable", "Contact your teacher.", 404);
  const state = {
    id: attempt.id,
    guild: assignment.guild,
    fight: assignment.fight,
    student: student.id,
  };
  const next =
    student.characterClass && student.gender
      ? "/student/guilds/" + assignment.guild + "/fights?canvas=1"
      : "/student/character-select";
  const res = page(
    "Opening Quest Academy",
    '<script>localStorage.setItem("studentId",' +
      JSON.stringify(student.id) +
      ');sessionStorage.setItem("canvasQuest",' +
      JSON.stringify(JSON.stringify(state)) +
      ");location.replace(" +
      JSON.stringify(next) +
      ")</script>",
  );
  res.headers.set(
    "Set-Cookie",
    await issueSession(repository, session, "student", student.id),
  );
  return res;
}
export async function deliverGrades(env: Environment) {
  if (!env.QUEST_LTI_SECRET) return;
  const db = neon(env.DATABASE_URL);
  const rows =
    await db`UPDATE quest_canvas.lti_attempts SET retry_after=now()+interval '2 minutes'
    WHERE id IN (SELECT a.id FROM quest_canvas.lti_attempts a WHERE NOT a.delivered AND a.retry_after<=now() AND EXISTS
      (SELECT 1 FROM quest_canvas.lti_runs r JOIN combat_results c ON c.session_id=r.session_id WHERE r.attempt=a.id AND c.student_id=a.student AND c.fight_id=a.fight AND c.victory)
      ORDER BY a.retry_after LIMIT 25 FOR UPDATE SKIP LOCKED) RETURNING id,endpoint,sourced`;
  for (const a of rows) {
    if (
      await sendVictory(a.endpoint, a.sourced, env.QUEST_LTI_SECRET).catch(
        () => false,
      )
    )
      await db`UPDATE quest_canvas.lti_attempts SET delivered=true WHERE id=${a.id}`;
  }
}
