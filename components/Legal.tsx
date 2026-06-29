// Privacy Policy + Terms of Service. Public pages (rendered before the auth gate) at
// /privacy and /terms. Reviewed/approved by legal. Tailored to CaterTots' actual practices
// (children's data + COPPA, Stripe payments, wallet-credit cancellations).
import React from 'react';
import logo from '../src/assets/images/Webp.svg';

const EFFECTIVE_DATE = 'June 28, 2026';
const COMPANY = 'Cater Tots Too, Inc. ("CaterTots")';
const CONTACT_EMAIL = 'support@catertots.com';

const Shell: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="min-h-screen bg-cream text-stone-700 font-sans">
    <div className="max-w-3xl mx-auto px-6 py-10">
      <a href="/" className="inline-flex items-center gap-2 mb-8"><img src={logo} alt="CaterTots" className="h-10 w-auto" referrerPolicy="no-referrer" /></a>
      <h1 className="text-3xl sm:text-4xl font-display font-black text-stone-900">{title}</h1>
      <p className="text-sm text-stone-400 font-bold mt-1 mb-8">Last updated: {EFFECTIVE_DATE}</p>
      <div className="legal-body space-y-6 text-[15px] leading-relaxed">{children}</div>
      <div className="mt-12 pt-6 border-t border-stone-200 text-sm text-stone-400">
        <a href="/privacy" className="font-bold hover:text-brand-green">Privacy Policy</a>
        <span className="mx-2">·</span>
        <a href="/terms" className="font-bold hover:text-brand-green">Terms of Service</a>
        <span className="mx-2">·</span>
        <a href="/" className="font-bold hover:text-brand-green">Home</a>
      </div>
    </div>
    <style>{`.legal-body h2{font-family:'Outfit',sans-serif;font-weight:900;font-size:20px;color:#1c1917;margin-top:8px}
      .legal-body h3{font-weight:800;color:#292524;margin-top:8px}
      .legal-body p{color:#57534e}
      .legal-body ul{list-style:disc;padding-left:22px;color:#57534e}
      .legal-body li{margin:4px 0}
      .legal-body b{color:#292524}`}</style>
  </div>
);

export const PrivacyPolicy: React.FC = () => (
  <Shell title="Privacy Policy">
    <p>{COMPANY} provides pre-ordered school lunch service through our website and app. This Policy explains what we collect, how we use it, and your choices. Because we serve families, it also describes how we handle children's information.</p>

    <h2>Information we collect</h2>
    <ul>
      <li><b>Account &amp; contact:</b> parent/guardian name, email, phone, and address; school account details for schools.</li>
      <li><b>Children's information (provided by the parent/guardian):</b> a child's first/last name, grade, school, birthday, food allergies, and dietary preferences — used solely to prepare and deliver the right meals safely.</li>
      <li><b>Orders &amp; activity:</b> meals ordered, schedules, ratings/feedback, wallet credit, and loyalty points.</li>
      <li><b>Payments:</b> processed by <b>Stripe</b>. We do not store full card numbers; we keep limited records (e.g., a Stripe customer reference and receipts).</li>
      <li><b>Technical:</b> device/app data and push-notification tokens (if you opt in), and basic logs for security and reliability.</li>
    </ul>

    <h2>How we use information</h2>
    <ul>
      <li>To take and fulfill lunch orders, prepare allergy-appropriate meals, and deliver to the correct school.</li>
      <li>To process payments, apply wallet credit, and send receipts and service notices.</li>
      <li>To send order reminders and updates you've enabled (you can opt out of non-essential messages).</li>
      <li>To operate, secure, and improve the service.</li>
    </ul>

    <h2>Children's privacy (COPPA)</h2>
    <p>Children do not use CaterTots directly — accounts are created and managed by a parent/guardian, who provides their child's information. We collect children's data only as needed to provide the meal service, do not sell it, and do not use it for advertising. A parent/guardian may review, update, or request deletion of their child's information at any time by contacting us at <b>{CONTACT_EMAIL}</b>.</p>

    <h2>How we share information</h2>
    <ul>
      <li><b>Service providers</b> that run the platform on our behalf: Google Firebase (database, authentication, storage, hosting), Stripe (payments), and our email provider for transactional messages.</li>
      <li><b>Your school</b> receives the information needed to coordinate delivery and meals (e.g., your child's name, grade, meal, and allergy notes).</li>
      <li><b>Legal/safety</b> reasons when required by law or to protect people and the service.</li>
    </ul>
    <p>We do <b>not</b> sell personal information.</p>

    <h2>Security &amp; retention</h2>
    <p>We use industry-standard safeguards and keep information only as long as needed to provide the service and meet legal/accounting obligations. No system is perfectly secure, but we work to protect your data.</p>

    <h2>Your choices</h2>
    <p>You can update your account and children's details in the app, adjust notification preferences, and request access to or deletion of your data by emailing <b>{CONTACT_EMAIL}</b>.</p>

    <h2>Contact</h2>
    <p>Questions about this Policy? Email <b>{CONTACT_EMAIL}</b>.</p>
  </Shell>
);

export const Terms: React.FC = () => (
  <Shell title="Terms of Service">
    <p>These Terms govern your use of {COMPANY} and the ordering of meals through our website and app. By creating an account or placing an order, you agree to these Terms.</p>

    <h2>Accounts</h2>
    <p>You must be a parent/guardian (or an authorized school representative) to create an account. You're responsible for the accuracy of the information you provide — including your child's allergies and dietary needs — and for keeping your login secure.</p>

    <h2>Ordering &amp; cut-off times</h2>
    <p>Meals are pre-ordered by date. Each day has an ordering cut-off; after the regular cut-off only a limited "emergency lunch" may be available, and after the final cut-off ordering for that day closes. Menus may vary and items are subject to availability.</p>

    <h2>Payments</h2>
    <p>Payments are processed securely by Stripe. Prices are shown at checkout. Schools may be invoiced per their agreement.</p>

    <h2>Cancellations, changes &amp; credit</h2>
    <p><b>We do not issue cash refunds.</b> When you cancel an eligible paid order, the value is returned to your <b>CaterTots wallet credit</b>, which you can apply to future orders. The amount of credit depends on how far in advance you cancel, relative to the meal date:</p>
    <ul>
      <li><b>7 or more days before</b> the meal — <b>100%</b> credit</li>
      <li><b>2 to 6 days before</b> — <b>75%</b> credit</li>
      <li><b>1 day before</b> — <b>50%</b> credit</li>
      <li><b>Same day / after cut-off</b> — <b>no credit</b></li>
    </ul>
    <p>Changing a meal to a different option returns <b>100%</b> of the original meal's value as credit toward the new selection (you pay any difference). Wallet credit has no cash value, is non-transferable, and is tied to your account.</p>

    <h2>Tots Club membership</h2>
    <p>If you join a membership plan, covered meals are included per the plan's terms. You can change, pause, or cancel a plan as described in the app; membership fees already billed are not refunded to cash but may be reflected as wallet credit at our discretion.</p>

    <h2>Allergies &amp; food safety</h2>
    <p>We take allergies seriously and flag a child's saved allergens throughout ordering. However, our kitchen handles many ingredients, and we cannot guarantee a meal is free of all traces of an allergen. You're responsible for keeping your child's allergy information current and for choosing appropriate meals. If no safe option is available for a given day, contact us and we'll help arrange one.</p>

    <h2>Delivery</h2>
    <p>Meals are delivered to your child's school on scheduled service days. Delivery timing may vary; we'll notify you of significant changes where possible.</p>

    <h2>Acceptable use</h2>
    <p>Don't misuse the service, attempt to access other users' data, or use it unlawfully. We may suspend accounts that violate these Terms.</p>

    <h2>Disclaimers &amp; liability</h2>
    <p>The service is provided "as is." To the fullest extent permitted by law, {COMPANY} is not liable for indirect or incidental damages. Nothing here limits liability that cannot be limited by law.</p>

    <h2>Changes</h2>
    <p>We may update these Terms; material changes will be posted here with a new "last updated" date. Continued use means you accept the updated Terms.</p>

    <h2>Contact</h2>
    <p>Questions? Email <b>{CONTACT_EMAIL}</b>.</p>
  </Shell>
);

export default PrivacyPolicy;
