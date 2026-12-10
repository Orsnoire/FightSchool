import { useEffect, useState } from "react";
import { canvasQuest } from "@/lib/canvasQuest";
export function CanvasVictoryCredit({ room }: { room: string }) {
  const id = canvasQuest()?.id;
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      try {
        const r = await fetch("/api/lti/status", {
          method: "POST",
          body: new URLSearchParams({ attempt: id!, room }),
          signal: controller.signal,
        });
        if (!r.ok) throw new Error();
        const { state } = await r.json();
        if (state === "unassigned") return;
        if (state === "recorded") {
          setMessage("Full credit recorded in Canvas.");
          return;
        }
        setMessage(
          "Victory saved. Canvas credit is pending. You can return to the lobby.",
        );
      } catch {
        if (controller.signal.aborted) return;
        setMessage("Canvas credit status is unavailable.");
      }
      timer = setTimeout(check, 10000);
    }
    void check();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [id, room]);
  return message ? <p role="status">{message}</p> : null;
}
