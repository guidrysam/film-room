"use client";

import Link from "next/link";
import { useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import {
  formatGoogleSignInError,
  signInWithGoogle,
  signOutUser,
} from "@/lib/auth-google";

const choiceClass =
  "flex w-full flex-col rounded-2xl border border-white/[0.08] bg-zinc-950/50 px-5 py-5 text-left shadow-lg shadow-black/30 transition hover:border-white/20 hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50";

export default function Home() {
  const { user, loading } = useAuth();
  const [signInError, setSignInError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-zinc-300">
        <p className="text-sm">Loading…</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center px-4 py-16 text-zinc-50">
        <div className="w-full max-w-sm text-center">
          <h1 className="mb-3 text-2xl font-semibold text-white">Film Room</h1>
          <p className="mb-8 text-sm text-zinc-300">Sign in to Film Room.</p>
          <button
            type="button"
            disabled={signingIn}
            onClick={() => {
              setSignInError(null);
              setSigningIn(true);
              void signInWithGoogle()
                .catch((err) => {
                  setSignInError(formatGoogleSignInError(err));
                })
                .finally(() => setSigningIn(false));
            }}
            className="mb-3 w-full rounded-xl border border-white/10 bg-white py-3 text-sm font-semibold text-zinc-950 shadow-lg shadow-black/30 transition hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 disabled:opacity-60"
          >
            {signingIn ? "Signing in…" : "Sign in with Google"}
          </button>
          {signInError ? (
            <p className="mb-4 text-xs text-rose-300">{signInError}</p>
          ) : null}
          <p className="text-sm text-zinc-400">
            Player?{" "}
            <Link
              href="/player/sign-in"
              className="font-medium text-cyan-300 hover:text-cyan-200"
            >
              Sign in with username
            </Link>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-4 py-16 text-zinc-50">
      <div className="w-full max-w-md">
        <div className="mb-8 flex items-end justify-between gap-3">
          <h1 className="text-2xl font-semibold text-white">Film Room</h1>
          <button
            type="button"
            onClick={() => void signOutUser()}
            className="text-sm text-zinc-400 transition hover:text-zinc-100"
          >
            Sign out
          </button>
        </div>
        <div className="flex flex-col gap-3">
          <Link href="/app/film" className={choiceClass}>
            <span className="text-base font-semibold text-white">My Film</span>
            <span className="mt-1 text-sm text-zinc-400">
              Watch room, mark, and highlights
            </span>
          </Link>
          <Link href="/app" className={choiceClass}>
            <span className="text-base font-semibold text-white">Shared</span>
            <span className="mt-1 text-sm text-zinc-400">
              Watch room, mark, and highlights
            </span>
          </Link>
        </div>
      </div>
    </div>
  );
}
