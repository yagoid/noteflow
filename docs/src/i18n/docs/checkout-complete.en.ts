// English copy for the /checkout-complete page: where Stripe Checkout sends the buyer after
// paying (the success_url the app sets, so the URL must not move). Source of truth for the shape
// (`CheckoutCompleteContent = typeof checkoutCompleteEn`, see checkout-complete.es.ts). The app
// labels it names (Settings → Account, Refresh, Manage subscription) are those of this repo's
// src/i18n/en/settings.ts. %PRICING_URL% is filled with a locale-aware link in
// CheckoutCompletePage.astro.

export const checkoutCompleteEn = {
  meta: {
    title: 'Payment received — NoteFlow Cloud',
    description:
      'Your NoteFlow Cloud payment went through. Go back to NoteFlow: Cloud switches itself on within a few seconds.',
  },

  hero: {
    kicker: 'NoteFlow Cloud · Payment',
    h1: 'Payment<br />received.',
    tagline: 'Thanks for subscribing to NoteFlow Cloud. You can close this tab and go back to NoteFlow.',
  },

  next: {
    title: 'Back in NoteFlow',
    html: 'NoteFlow Cloud <strong>switches itself on within a few seconds</strong>, with nothing to copy or activate. The first time, the app asks you to choose how your notes are encrypted.',
  },

  items: [
    'Not on yet? In NoteFlow, go to <strong>Settings → Account</strong> and click <strong>Refresh</strong>.',
    'Your <strong>receipt</strong> arrives by email from <strong>Link</strong>, Stripe’s checkout, which processes the payment. On your card statement the charge appears as <code>LINK.COM* NOTEFLOW</code>.',
    'To cancel, change your card or download invoices, open <strong>Settings → Account → Manage subscription</strong> in the app.',
  ],

  help: 'A problem with the payment? Contact Link’s support from your receipt email, or write to us at <strong>yago.igle@gmail.com</strong>. Plans and prices: <a href="%PRICING_URL%">pricing</a>.',
};

export type CheckoutCompleteContent = typeof checkoutCompleteEn;
