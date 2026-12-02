import React from "react";
import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Cookies Policy — QuorixStream",
  description: "How QuorixStream uses essential cookies and local storage for authentication and smooth video playback.",
};

export default function CookiesPolicyPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-8 py-4">
      <header className="border-b border-zinc-800 pb-6">
        <p className="text-xs font-bold uppercase tracking-wider text-fuchsia-400">Privacy</p>
        <h1 className="mt-1 text-3xl font-extrabold text-white">Cookies Policy</h1>
        <p className="mt-2 text-xs text-zinc-400">Last updated: December 2026</p>
      </header>

      <div className="space-y-6 text-sm leading-relaxed text-zinc-300">
        <section className="space-y-2">
          <h2 className="text-lg font-bold text-white">1. What Are Cookies?</h2>
          <p>
            Cookies are small text files stored on your device by your web browser when you visit a
            website. Along with browser local storage, they help <strong>QuorixStream</strong> keep
            you signed in, protect video streams, and deliver a smooth streaming experience.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-bold text-white">2. Cookies &amp; Storage We Use</h2>
          <p>
            QuorixStream uses <strong>only strictly necessary and functional storage</strong>. We do{" "}
            <strong>not</strong> use third-party advertising cookies or cross-site behavioral
            trackers.
          </p>

          <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-zinc-900/50">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800 bg-zinc-950/70 text-zinc-400">
                <tr>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Purpose</th>
                  <th className="px-4 py-3">Duration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/80 text-zinc-300">
                <tr>
                  <td className="px-4 py-3 font-mono text-fuchsia-300">streamv_token</td>
                  <td className="px-4 py-3">Essential (HTTP-only Cookie)</td>
                  <td className="px-4 py-3">
                    Authenticates your account session securely for favorites, watch history, Watch
                    Parties, and Admin access.
                  </td>
                  <td className="px-4 py-3">30 days (or until Sign Out)</td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-mono text-fuchsia-300">streamv_token</td>
                  <td className="px-4 py-3">Essential (Local Storage)</td>
                  <td className="px-4 py-3">
                    Supports authenticated real-time Socket.IO connections for Watch Party rooms.
                  </td>
                  <td className="px-4 py-3">Until Sign Out</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-white">3. Managing or Clearing Cookies</h2>
          <p>
            You can clear or block cookies at any time through your browser settings (Chrome,
            Firefox, Safari, Edge). Please note that disabling essential cookies will prevent you
            from staying signed in, saving favorites, tracking watch history, or hosting Watch
            Parties.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-white">4. Updates to This Policy</h2>
          <p>
            If we ever introduce new features that require additional cookies, we will update this
            page clearly with the new details and effective date.
          </p>
        </section>
      </div>

      <footer className="flex flex-wrap gap-4 border-t border-zinc-800 pt-6 text-xs font-semibold text-fuchsia-400">
        <Link href="/terms" className="hover:underline">
          View Terms of Use &rarr;
        </Link>
        <Link href="/about" className="hover:underline">
          About QuorixStream &rarr;
        </Link>
      </footer>
    </div>
  );
}
