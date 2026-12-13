import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/ui";
import { PORTFOLIO_URL } from "@/lib/site";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Privacy" };

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-base font-semibold text-fg">{title}</h2>
      {children}
    </section>
  );
}

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Privacy" description="Last updated 13 December 2026" />
      <div className="card space-y-6 p-6 text-sm leading-relaxed text-body">
        <p>
          This is a personal portfolio project. You can browse and search jobs without signing in,
          and without giving any information. This page explains what is kept if you do sign in.
        </p>

        <Section title="Signing in with Google">
          <p>
            When you sign in, Google tells this site your name, email address and profile picture,
            and this site stores them. It also stores your Google account ID and the sign-in tokens
            Google issues for it. It does not read your Gmail, contacts or anything else in your
            Google account.
          </p>
          <p>
            Each time you sign in, a session record is stored with the time, your IP address and
            your browser&apos;s description (user agent). You stay signed in for up to 7 days after
            your last visit. The session record, including the IP address and browser, is kept until
            you sign out or the account is deleted.
          </p>
          <p>
            Sign-in is limited to invited test accounts for now, so most visitors will not have any
            of this stored.
          </p>
        </Section>

        <Section title="Saved jobs">
          <p>
            If you save a job, this site stores the job&apos;s title, company and location, your
            application status and any notes you write, so only you can see them.
          </p>
        </Section>

        <Section title="Payments">
          <p>
            Payments are a demo that runs on Stripe in test mode, so no real money moves and you
            should only use Stripe&apos;s test card. Stripe&apos;s own pages take the card details;
            they never reach this site. This site keeps a Stripe customer ID, subscription and
            payment IDs, their status, amount, currency and dates. Stripe also receives your name
            and email to create the test customer.
          </p>
        </Section>

        <Section title="IP addresses and rate limiting">
          <p>
            To stop the API being overloaded, requests to the API are counted per IP address. The
            count is kept in Redis and deleted automatically after 60 seconds. Ordinary page views
            are not counted this way.
          </p>
        </Section>

        <Section title="Cookies">
          <p>
            Two cookies are for signing in: a session cookie (kept for up to 7 days) and a
            short-lived cookie (a few minutes) used while you are being sent to Google and back.
            They are set only if you sign in.
          </p>
          <p>
            One cookie remembers your colour theme. It stores only the word light, dark or system,
            lasts a year, and is set only when you use the theme switch in the header. It is never
            used for tracking. There are no advertising or tracking cookies.
          </p>
        </Section>

        <Section title="Analytics and tracking">
          <p>
            There are no analytics, trackers or advertising scripts on this site. The hosting
            providers below keep their usual server logs.
          </p>
        </Section>

        <Section title="Where it is hosted">
          <p>
            The site runs on Vercel, the database is on Neon (Postgres) and the rate-limit counters
            are on Upstash (Redis). Google handles sign-in and Stripe handles test payments.
          </p>
        </Section>

        <Section title="Deleting your data">
          <p>
            To have your account and everything stored about it deleted, get in touch through{" "}
            <a
              href={PORTFOLIO_URL}
              target="_blank"
              rel="noopener"
              className="font-medium text-brand-link underline"
            >
              my portfolio<span className="sr-only"> (opens in a new tab)</span>
            </a>
            . Deleting an account also deletes its saved jobs, sessions and payment records here.
            Test-mode records held by Stripe are separate and are not real payments.
          </p>
        </Section>
      </div>
    </div>
  );
}
