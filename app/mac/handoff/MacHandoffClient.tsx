"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { signInWithCustomToken } from "firebase/auth";
import { auth } from "@/lib/firebase";

export default function MacHandoffClient() {
  const params = useSearchParams();
  const router = useRouter();
  const code = useMemo(() => (params.get("code") ?? "").trim(), [params]);
  const nextPath = useMemo(() => {
    const raw = (params.get("next") ?? "/app/film").trim();
    return raw.startsWith("/") ? raw : "/app/film";
  }, [params]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!code) {
      setError("Missing handoff code.");
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(
          `/api/mac/web-handoff?code=${encodeURIComponent(code)}`,
          { cache: "no-store" },
        );
        const data = (await res.json()) as {
          customToken?: string;
          error?: string;
        };
        if (!res.ok || !data.customToken) {
          throw new Error(data.error || "Handoff failed.");
        }
        await signInWithCustomToken(auth, data.customToken);
        if (!cancelled) router.replace(nextPath);
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Handoff failed.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [code, nextPath, router]);

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-3 px-4 py-10 text-zinc-100">
      <h1 className="text-xl font-semibold tracking-tight">Opening Film Room</h1>
      {error ? (
        <p className="text-sm text-rose-300">{error}</p>
      ) : (
        <p className="text-sm text-zinc-400">
          Signing you in from Game Cap…
        </p>
      )}
    </main>
  );
}
