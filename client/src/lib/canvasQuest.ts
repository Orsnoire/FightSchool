export function canvasQuest() {
  try {
    const value = JSON.parse(sessionStorage.getItem("canvasQuest") || "null");
    if (
      value?.student === localStorage.getItem("studentId") &&
      ["id", "guild", "fight"].every(
        (k) =>
          typeof value[k] === "string" && /^[0-9a-f-]{36}$/i.test(value[k]),
      )
    )
      return value as {
        id: string;
        guild: string;
        fight: string;
        student: string;
      };
  } catch {
    /* Other browser tabs may have no assignment. */
  }
  return null;
}
export async function bindCanvasRoom(room: string) {
  const q = canvasQuest();
  if (!q) throw new Error("Reopen the assignment in Canvas.");
  const r = await fetch("/api/lti/bind", {
    method: "POST",
    body: new URLSearchParams({ room, attempt: q.id }),
  });
  if (!r.ok)
    throw new Error(
      "Unable to connect this battle to your assignment. Reopen it from Canvas.",
    );
}
