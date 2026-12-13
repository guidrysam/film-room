import { createWebHandoff, consumeWebHandoff } from "@/lib/mac-web-handoff";
import { requireBearerUid } from "@/lib/ai/auth";
import { verifyFirebaseIdTokenRest } from "@/lib/firebase-id-token";

export const runtime = "nodejs";

function errorResponse(err: unknown): Response {
  const msg = err instanceof Error ? err.message : "UNKNOWN";
  if (msg === "AUTH_REQUIRED") {
    return Response.json({ error: "Sign in required." }, { status: 401 });
  }
  if (
    msg === "HANDOFF_REQUIRED" ||
    msg === "HANDOFF_INVALID" ||
    msg === "HANDOFF_USED" ||
    msg === "HANDOFF_EXPIRED" ||
    msg === "HANDOFF_INCOMPLETE"
  ) {
    return Response.json({ error: msg }, { status: 400 });
  }
  console.error("[mac/web-handoff]", err);
  return Response.json({ error: "Handoff failed." }, { status: 500 });
}

/**
 * POST — Cap (Bearer) mints a one-time browser handoff.
 * GET  — Browser consumes ?code= and receives a Firebase customToken.
 */
export async function POST(request: Request) {
  try {
    const uid = await requireBearerUid(request);
    const authHeader = request.headers.get("authorization") ?? "";
    const token = authHeader.startsWith("Bearer ")
      ? authHeader.slice("Bearer ".length)
      : "";
    let email: string | undefined;
    try {
      const decoded = await verifyFirebaseIdTokenRest(token);
      email = decoded.email;
    } catch {
      /* ignore */
    }
    const handoff = await createWebHandoff({ uid, email });
    return Response.json(handoff);
  } catch (err) {
    return errorResponse(err);
  }
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const code = (url.searchParams.get("code") ?? "").trim();
    const result = await consumeWebHandoff(code);
    return Response.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
