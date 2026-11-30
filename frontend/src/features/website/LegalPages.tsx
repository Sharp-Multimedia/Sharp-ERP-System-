import { useEffect, type ReactNode } from "react";
import { Link } from "react-router-dom";

import { BrandLogo } from "@/components/brand/BrandLogo";

import { LEGAL } from "./siteConfig";
import { Container } from "./ui";

/** Public legal pages: /privacy, /terms, /data-deletion (required by Meta for WhatsApp Embedded Signup). */

function LegalLayout({ title, children }: { title: string; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} | ${LEGAL.product}`;
    window.scrollTo(0, 0);
  }, [title]);
  return (
    <div className="min-h-dvh bg-white">
      <header className="border-b border-line">
        <Container className="flex h-16 items-center justify-between">
          <Link to="/" aria-label={`${LEGAL.product} home`}>
            <BrandLogo />
          </Link>
          <nav className="flex gap-4 text-sm font-medium text-muted">
            <Link to="/privacy" className="hover:text-ink">Privacy</Link>
            <Link to="/terms" className="hover:text-ink">Terms</Link>
            <Link to="/data-deletion" className="hover:text-ink">Data deletion</Link>
          </nav>
        </Container>
      </header>
      <main>
        <Container className="max-w-3xl py-12">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
          <p className="mt-2 text-sm text-subtle">Last updated: {LEGAL.updated}</p>
          <div className="mt-8 space-y-8 text-[15px] leading-relaxed text-ink">{children}</div>
        </Container>
      </main>
      <footer className="border-t border-line bg-surface">
        <Container className="py-6 text-center text-sm text-subtle">
          © {new Date().getFullYear()} {LEGAL.company}. Contact: <a className="text-brand-700 hover:underline" href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>
        </Container>
      </footer>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-xl font-semibold">{title}</h2>
      <div className="space-y-3 text-muted [&_li]:ml-5 [&_li]:list-disc [&_strong]:text-ink [&_ul]:space-y-1.5">{children}</div>
    </section>
  );
}

const Mail = () => <a className="text-brand-700 hover:underline" href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>;

export function PrivacyPage() {
  return (
    <LegalLayout title="Privacy Policy">
      <p className="text-muted">
        {LEGAL.product} ("we", "us") is billing, inventory and retail management software operated by {LEGAL.company}. This policy explains
        what information we handle when businesses ("customers") and their staff use {LEGAL.product}, including its WhatsApp features, and how
        we protect it. We follow India's Digital Personal Data Protection Act, 2023.
      </p>
      <Section title="1. Information we collect">
        <ul>
          <li><strong>Account information:</strong> name, email address, phone number and password (stored only as a secure hash) of business owners and staff.</li>
          <li><strong>Business information:</strong> business and store names, addresses, GSTIN, products, prices, stock, purchases, bills, payments and staff records that you enter.</li>
          <li><strong>Your customers' information:</strong> names, phone numbers, addresses, purchase history, amounts due and WhatsApp consent that a business records about its own customers.</li>
          <li><strong>WhatsApp Business data:</strong> when a business connects WhatsApp, we receive its WhatsApp Business Account ID, phone number ID, display name, an access token issued by Meta, message templates, and the delivery status (sent, delivered, read, failed) of messages sent through {LEGAL.product}.</li>
          <li><strong>Website visits:</strong> the pages viewed on our website, the site or campaign link that brought you, and the device type, under a random ID kept in your browser (no IP address and no advertising cookies). If you later send our demo form, sign up or log in from that browser, we link those visits to your name so our team knows what you looked at. Browsers set to “Do Not Track” are not counted.</li>
          <li><strong>Technical information:</strong> device and browser details, IP address, login sessions and an activity log, used for security and to keep the service working.</li>
        </ul>
      </Section>
      <Section title="2. How we use information">
        <ul>
          <li>To provide the service: billing, stock, reports, the online shop, and sending bills and offers on WhatsApp when the business asks us to.</li>
          <li>To keep accounts secure, prevent misuse and fix problems.</li>
          <li>To contact business owners about their account, subscription and support requests.</li>
        </ul>
        <p>
          We <strong>do not sell</strong> personal data and <strong>do not use</strong> WhatsApp or customer data for advertising. Data received through
          Meta's platform is used only to send and track the messages that the business itself requests, in line with Meta's Platform Terms and the
          WhatsApp Business Messaging Policy.
        </p>
      </Section>
      <Section title="3. Who controls your customers' data">
        <p>
          Each business decides what it records about its own customers and whom it messages. For that data the business is responsible (the "data
          fiduciary") and {LEGAL.product} processes it on the business's behalf. Businesses must only send WhatsApp offers to customers who have agreed to receive them.
        </p>
      </Section>
      <Section title="4. Sharing">
        <ul>
          <li><strong>Meta Platforms (WhatsApp):</strong> message content and recipient phone numbers, only to deliver messages the business sends.</li>
          <li><strong>Hosting and email providers</strong> that run our servers, database and emails, under confidentiality obligations.</li>
          <li><strong>Authorities</strong>, only when required by law.</li>
        </ul>
      </Section>
      <Section title="5. Storage and security">
        <p>
          Data is sent over encrypted connections (HTTPS). Passwords are hashed, access to each business's data is limited to that business's users by role and
          store, WhatsApp access tokens are stored securely and never shown in the app, and important actions are recorded in an audit log.
        </p>
      </Section>
      <Section title="6. How long we keep data">
        <p>
          We keep data while the business account is active. After an account is closed or deletion is requested, we delete or anonymise it within 30 days,
          except records a business is legally required to keep (for example GST invoices), which are kept only as long as the law requires.
        </p>
      </Section>
      <Section title="7. Your rights">
        <p>
          You can ask to see, correct or delete your personal data, or withdraw consent. Customers of a business can also contact that business directly. See our{" "}
          <Link to="/data-deletion" className="text-brand-700 hover:underline">data deletion instructions</Link>.
        </p>
      </Section>
      <Section title="8. Cookies">
        <p>We use only essential cookies and browser storage to keep you signed in, protect forms, and remember settings such as language. We do not use advertising cookies.</p>
      </Section>
      <Section title="9. Contact">
        <p>
          Questions or requests: <Mail />. Grievance officer: {LEGAL.company}, <Mail />. We may update this policy; the date above shows the latest version.
        </p>
      </Section>
    </LegalLayout>
  );
}

export function TermsPage() {
  return (
    <LegalLayout title="Terms of Service">
      <p className="text-muted">
        These terms apply to the use of {LEGAL.product}, provided by {LEGAL.company}. By creating an account or using the service you agree to them.
      </p>
      <Section title="1. The service">
        <p>{LEGAL.product} provides online software for billing (POS), inventory, purchasing, customers, staff, an online shop and WhatsApp messaging for retail businesses.</p>
      </Section>
      <Section title="2. Accounts">
        <ul>
          <li>You must give correct information and keep your password safe. You are responsible for activity under your account and your staff's accounts.</li>
          <li>The business owner controls who in the business can access what.</li>
        </ul>
      </Section>
      <Section title="3. Free trial and subscription">
        <p>New businesses get a free trial. After that, continued use requires a paid plan as shown on our website. Prices exclude taxes unless stated.</p>
      </Section>
      <Section title="4. WhatsApp features">
        <ul>
          <li>Connecting WhatsApp creates or links a WhatsApp Business Account owned by your business with Meta. You must accept and follow Meta's WhatsApp Business Terms and the WhatsApp Business Messaging Policy.</li>
          <li>Send offers only to customers who have agreed to receive them, and stop messaging anyone who asks you to.</li>
          <li>Meta charges your business directly for messages, using the payment method you add to your WhatsApp account. These charges are separate from your {LEGAL.product} plan.</li>
          <li>You can disconnect WhatsApp at any time from the WhatsApp page in {LEGAL.product}.</li>
        </ul>
      </Section>
      <Section title="5. Acceptable use">
        <p>Do not use the service for unlawful activity, spam, fraud, or to upload content you have no right to use, and do not try to access other businesses' data or disrupt the service.</p>
      </Section>
      <Section title="6. Your data">
        <p>
          Your business data belongs to you. You can export your reports and request deletion as described in our{" "}
          <Link to="/privacy" className="text-brand-700 hover:underline">Privacy Policy</Link>. You are responsible for the accuracy of bills, prices and tax details you enter.
        </p>
      </Section>
      <Section title="7. Availability and liability">
        <p>
          We work to keep the service available and your data safe, but the service is provided "as is". To the extent allowed by law, our total liability is limited
          to the fees you paid us in the 3 months before the claim, and we are not liable for indirect losses such as lost profit.
        </p>
      </Section>
      <Section title="8. Ending the service">
        <p>You may stop using the service at any time. We may suspend accounts that break these terms or remain unpaid, after notice where possible.</p>
      </Section>
      <Section title="9. Law">
        <p>These terms are governed by the laws of India. We may update them; continued use after an update means you accept the new terms.</p>
      </Section>
      <Section title="10. Contact">
        <p><Mail /></p>
      </Section>
    </LegalLayout>
  );
}

export function DataDeletionPage() {
  return (
    <LegalLayout title="Data Deletion Instructions">
      <Section title="Disconnect WhatsApp">
        <p>
          A business owner can remove {LEGAL.product}'s access to their WhatsApp Business Account at any time: open <strong>WhatsApp</strong> in {LEGAL.product} and
          choose <strong>Disconnect</strong>. The stored access token is deleted immediately. You can also remove the app from Meta Business Settings → Integrations / Connected apps.
        </p>
      </Section>
      <Section title="Delete your account and data">
        <ul>
          <li>Email <Mail /> from the email address registered with your account, with the subject <strong>"Delete my data"</strong>, and include your business name.</li>
          <li>We confirm the request within 7 days and delete or anonymise your account, business data and WhatsApp connection data within 30 days.</li>
          <li>Records that the law requires a business to keep (for example GST invoices) are kept only for the required period and then deleted.</li>
        </ul>
      </Section>
      <Section title="If you are a customer of a shop">
        <p>Ask the shop to delete your details, or email <Mail /> with the shop name and your phone number and we will pass on and complete the request.</p>
      </Section>
    </LegalLayout>
  );
}
