import "server-only";

import { randomBytes } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { adminFirestore, getAdminAuth } from "@/lib/firebase-admin";

const COL = "macWebHandoffs";
const TTL_MS = 2 * 60 * 1000;

function randomCode(len: number): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = randomBytes(len);
  let out = "";
  for (let i = 0; i < len; i++) {
    out += alphabet[bytes[i]! % alphabet.length]!;
  }
  return out;
}

/** Cap → browser: short-lived code that signs the web app in as the Cap user. */
export async function createWebHandoff(input: {
  uid: string;
  email?: string;
  displayName?: string;
}): Promise<{ handoffCode: string; path: string; expiresInSec: number }> {
  const handoffCode = randomCode(24);
  const expiresAtMs = Date.now() + TTL_MS;
  const auth = await getAdminAuth();
  const customToken = await auth.createCustomToken(input.uid, {
    webHandoff: true,
  });
  await adminFirestore.collection(COL).doc(handoffCode).set({
    handoffCode,
    uid: input.uid,
    ...(input.email ? { email: input.email } : {}),
    ...(input.displayName ? { displayName: input.displayName } : {}),
    customToken,
    status: "pending",
    expiresAtMs,
    createdAt: FieldValue.serverTimestamp(),
  });
  return {
    handoffCode,
    path: `/mac/handoff?code=${encodeURIComponent(handoffCode)}`,
    expiresInSec: Math.floor(TTL_MS / 1000),
  };
}

export async function consumeWebHandoff(handoffCode: string): Promise<{
  customToken: string;
  uid: string;
  email?: string;
  displayName?: string;
}> {
  const code = handoffCode.trim();
  if (!code) throw new Error("HANDOFF_REQUIRED");
  const snap = await adminFirestore.collection(COL).doc(code).get();
  if (!snap.exists) throw new Error("HANDOFF_INVALID");
  const data = snap.data() ?? {};
  const expiresAtMs =
    typeof data.expiresAtMs === "number" ? data.expiresAtMs : 0;
  if (data.status === "consumed" || data.status === "expired") {
    throw new Error("HANDOFF_USED");
  }
  if (expiresAtMs < Date.now()) {
    await snap.ref.set({ status: "expired" }, { merge: true });
    throw new Error("HANDOFF_EXPIRED");
  }
  const customToken =
    typeof data.customToken === "string" ? data.customToken : "";
  const uid = typeof data.uid === "string" ? data.uid : "";
  if (!customToken || !uid) throw new Error("HANDOFF_INCOMPLETE");
  await snap.ref.set(
    {
      status: "consumed",
      customToken: FieldValue.delete(),
      consumedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
  return {
    customToken,
    uid,
    ...(typeof data.email === "string" ? { email: data.email } : {}),
    ...(typeof data.displayName === "string"
      ? { displayName: data.displayName }
      : {}),
  };
}
