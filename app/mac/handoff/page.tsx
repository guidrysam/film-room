import { Suspense } from "react";
import MacHandoffClient from "./MacHandoffClient";

export default function MacHandoffPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto flex min-h-screen max-w-md items-center justify-center px-4 text-sm text-zinc-400">
          Loading…
        </main>
      }
    >
      <MacHandoffClient />
    </Suspense>
  );
}
