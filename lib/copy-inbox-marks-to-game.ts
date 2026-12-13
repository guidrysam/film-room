import {
  collection,
  doc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
  arrayUnion,
} from "firebase/firestore";
import { firestore } from "@/lib/firebase";
import { gameAccessDenormFromUid } from "@/lib/game-access-denorm";

const EVENT_TYPES = new Set([
  "goal",
  "opp_goal",
  "shot",
  "opp_shot",
  "hl",
  "highlight",
  "coach_mark",
  "sync_point",
  "note",
  "tag",
  "stat",
  "layout",
  "camera_switch",
]);

/**
 * Copy Cap marks stored on a My Film inbox source into a game timeline.
 * Used when opening Review from My Film so sidecar events are not stranded
 * under users/{uid}/filmSources/{id}/events.
 */
export async function copyInboxMarksToGame(opts: {
  uid: string;
  filmSourceId: string;
  gameId: string;
}): Promise<number> {
  const eventsSnap = await getDocs(
    collection(
      firestore,
      "users",
      opts.uid,
      "filmSources",
      opts.filmSourceId,
      "events",
    ),
  );
  if (eventsSnap.empty) return 0;

  const accessDenorm = gameAccessDenormFromUid(opts.uid);
  const eventIds: string[] = [];
  let copied = 0;

  for (const d of eventsSnap.docs) {
    const raw = d.data() as Record<string, unknown>;
    const type = typeof raw.type === "string" ? raw.type : "";
    if (!EVENT_TYPES.has(type)) continue;
    const t =
      typeof raw.t === "number" && Number.isFinite(raw.t)
        ? Math.max(0, raw.t)
        : 0;
    const eventRef = doc(collection(firestore, "games", opts.gameId, "events"));
    eventIds.push(eventRef.id);
    await setDoc(eventRef, {
      id: eventRef.id,
      type,
      t,
      createdAt: serverTimestamp(),
      ...accessDenorm,
      ...(typeof raw.label === "string" && raw.label.trim()
        ? { label: raw.label.trim() }
        : {}),
      ...(typeof raw.sourceId === "string" && raw.sourceId.trim()
        ? { sourceId: raw.sourceId.trim() }
        : { sourceId: opts.filmSourceId }),
      ...(raw.payload && typeof raw.payload === "object"
        ? { payload: raw.payload }
        : {}),
      ...(typeof raw.createdBy === "string" && raw.createdBy.trim()
        ? { createdBy: raw.createdBy.trim() }
        : { createdBy: opts.uid }),
      ...(typeof raw.createdByName === "string" && raw.createdByName.trim()
        ? { createdByName: raw.createdByName.trim() }
        : {}),
    });
    copied += 1;
  }

  if (eventIds.length > 0) {
    await updateDoc(doc(firestore, "games", opts.gameId), {
      eventIds: arrayUnion(...eventIds),
      updatedAt: serverTimestamp(),
    });
  }

  return copied;
}
