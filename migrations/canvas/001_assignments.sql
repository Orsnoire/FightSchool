CREATE SCHEMA quest_canvas;
--> statement-breakpoint
CREATE TABLE quest_canvas.lti_links (
  subject text NOT NULL, role text NOT NULL CHECK(role IN ('student','teacher')),
  actor uuid NOT NULL, PRIMARY KEY(subject,role), UNIQUE(role,actor)
);
--> statement-breakpoint
CREATE TABLE quest_canvas.lti_launches (
  token text PRIMARY KEY, nonce text UNIQUE NOT NULL, subject text NOT NULL, role text NOT NULL,
  resource text NOT NULL, endpoint text NOT NULL, sourced text NOT NULL,
  expires timestamptz NOT NULL DEFAULT now()+ interval '15 minutes'
);
--> statement-breakpoint
CREATE TABLE quest_canvas.lti_assignments (
  resource text PRIMARY KEY, teacher uuid NOT NULL REFERENCES teachers(id),
  guild uuid NOT NULL REFERENCES guilds(id), fight uuid NOT NULL REFERENCES fights(id)
);
--> statement-breakpoint
CREATE TABLE quest_canvas.lti_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), resource text NOT NULL REFERENCES quest_canvas.lti_assignments(resource),
  student uuid NOT NULL REFERENCES students(id), guild uuid NOT NULL REFERENCES guilds(id),
  fight uuid NOT NULL REFERENCES fights(id), endpoint text NOT NULL, sourced text NOT NULL,
  delivered boolean NOT NULL DEFAULT false,
  retry_after timestamptz NOT NULL DEFAULT now(), UNIQUE(resource,student)
);
--> statement-breakpoint
CREATE TABLE quest_canvas.lti_runs (
  attempt uuid NOT NULL REFERENCES quest_canvas.lti_attempts(id), session_id text NOT NULL REFERENCES live_combat_sessions(session_id),
  PRIMARY KEY(attempt,session_id)
);
