import React from "react";
import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms of Use — QuorixStream",
  description: "Terms of Use governing access to QuorixStream movies, TV shows, short clips, and Watch Party rooms.",
};

export default function TermsOfUsePage() {
  return (
    <div className="mx-auto max-w-3xl space-y-8 py-4">
      <header className="border-b border-zinc-800 pb-6">
        <p className="text-xs font-bold uppercase tracking-wider text-fuchsia-400">Legal</p>
        <h1 className="mt-1 text-3xl font-extrabold text-white">Terms of Use</h1>
        <p className="mt-2 text-xs text-zinc-400">Last updated: December 2026</p>
      </header>

      <div className="space-y-6 text-sm leading-relaxed text-zinc-300">
        <section className="space-y-2">
          <h2 className="text-lg font-bold text-white">1. Acceptance of Terms</h2>
          <p>
            By accessing or using <strong>QuorixStream</strong>, creating an account, watching
            movies, TV shows, or short clips, or joining a Watch Party room, you agree to be bound
            by these Terms of Use. If you do not agree with any part of these terms, please do not
            use the platform.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-white">2. Watch-Only License &amp; Anti-Piracy</h2>
          <p>
            All movies, TV shows, series episodes, short clips, artwork, and thumbnails hosted on
            QuorixStream are provided strictly for personal, non-commercial,{" "}
            <strong>watch-only streaming</strong> within the QuorixStream player. You agree NOT to:
          </p>
          <ul className="list-disc space-y-1.5 pl-5 text-zinc-300">
            <li>
              Download, rip, screen-record, capture, redistribute, or re-upload any video stream,
              HLS segment, or decryption key from QuorixStream.
            </li>
            <li>
              Bypass, reverse-engineer, or tamper with our signed stream URLs, AES-128 encryption,
              rate limits, or access controls.
            </li>
            <li>
              Use automated scrapers, bots, or download managers to extract media or metadata from
              the service.
            </li>
          </ul>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-white">3. User Accounts &amp; Security</h2>
          <p>
            You are responsible for keeping your account credentials confidential and for all
            activity under your account. You must provide accurate registration information and
            notify administrators if you suspect unauthorized access. We reserve the right to
            suspend or terminate accounts that violate these terms.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-white">4. Watch Party &amp; Community Conduct</h2>
          <p>
            Watch Party rooms allow friends to watch content together with live chat and reactions.
            When participating in Watch Parties, you agree not to post abusive, harassing, hateful,
            illegal, or spam messages. Room hosts and platform administrators may remove disruptive
            participants or close rooms at any time.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-white">5. Intellectual Property</h2>
          <p>
            All videos, branding, the QuorixStream name and logo, and platform
            software remain the property of QuorixStream or their respective creators and licensors.
            Nothing in these terms grants you ownership or commercial rights over any content.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-bold text-white">6. Service Availability &amp; Changes</h2>
          <p>
            QuorixStream is provided on an &quot;as is&quot; and &quot;as available&quot; basis. We
            may update the catalog, modify features, perform maintenance, or revise these Terms of
            Use at any time. Continued use of the platform after updates constitutes acceptance of
            the revised terms.
          </p>
        </section>
      </div>

      <footer className="flex flex-wrap gap-4 border-t border-zinc-800 pt-6 text-xs font-semibold text-fuchsia-400">
        <Link href="/cookies" className="hover:underline">
          View Cookies Policy &rarr;
        </Link>
        <Link href="/about" className="hover:underline">
          About QuorixStream &rarr;
        </Link>
      </footer>
    </div>
  );
}
