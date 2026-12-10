# Quest Academy Canvas assignments
The Canvas test integration uses a dedicated Worker and game interface at
`canvas-quest.bookwyrminteractive.studio`. Game traffic goes through a service
binding to the existing Quest Academy Worker, so an active group room is shared
with students playing directly. Canvas tables reside in the quest_canvas schema.
The game release, combat objects and main schema migration ledger are separate.

Install by URL with /api/lti/config.xml, consumer key uintah-questacademy,
and the QUEST_LTI_SECRET provisioned on the Canvas Worker. Save a graded
external-tool assignment before opening it as an instructor. Link a teacher
account, select a guild, then select a fight already assigned to that guild.
The guild's ordinary solo setting and membership rules apply.

Students link an existing account or create a nickname through the ordinary
student login. Launching the game opens a new tab. A new character goes through
character selection and the lobby. Return to assigned fight in the lobby opens
the matching guild fight and available group rooms. If necessary, join the
assigned guild using the existing guild membership flow.

A background job checks the persisted combat result for each bound room and
student, sends full credit, and retries pending grades. Grade delivery continues
when a student closes the tab. An instructor can check the receipt in Canvas.
