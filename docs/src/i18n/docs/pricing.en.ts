// English copy for the /pricing docs page (source of truth for the shape:
// `PricingContent = typeof pricingEn`, see pricing.es.ts). Strings with inline HTML
// are rendered with `set:html` in PricingPage.astro; %AI_PROVIDERS_URL% /
// %AI_PRIVACY_URL% placeholders are filled with locale-aware links there.
// All facts (plans, Cloud status) come from `.agents/context/monetization.md` —
// including the price figures in `plans` and the cloud bullets: keep them in sync with
// `.agents/context/monetization.md` § "Precios" and § "Visión de producto", and with
// the Lemon Squeezy variants. The checkout still shows the final price. There is no
// AI plan: the `ai` section only says the AI is free with the user's own provider.

export const pricingEn = {
  meta: {
    title: 'NoteFlow pricing — free forever, AI included, plus optional NoteFlow Cloud',
    description:
      'NoteFlow is free and everything essential stays free — the AI included, with the provider you already have: your ChatGPT, Claude or GitHub Copilot subscription, your own API key or Ollama. The only paid plan is NoteFlow Cloud (encrypted managed sync), for convenience: GitHub Sync stays free.',
  },

  hero: {
    kicker: 'NoteFlow · Pricing',
    h1: 'Free.<br />Forever.',
    tagline:
      'Everything essential is free and stays free — the AI included. The one paid plan buys convenience, not capability: you can sync for free with your own GitHub repo.',
  },

  toc: [
    { id: 'free', label: 'Free forever' },
    { id: 'plans', label: 'Plans & pricing' },
    { id: 'ai', label: 'AI' },
    { id: 'cloud', label: 'NoteFlow Cloud' },
    { id: 'compare', label: 'Free vs Cloud' },
  ],

  free: {
    title: 'Everything essential is free',
    intro: [
      'NoteFlow is local-first: your notes are plain <code>.md</code> files on your machine, and the whole product works without an account, a server or a subscription. This is the full app — not a trial tier.',
    ],
    cards: [
      {
        title: 'Editor & organization',
        html: 'The markdown editor, groups → folders → notes → sections, templates, sticky notes, views and shortcuts — all of it.',
      },
      {
        title: 'The Brain',
        html: 'The semantic index, note graph and related sections run <strong>100% locally</strong> — embeddings are computed on your machine, no cloud involved.',
      },
      {
        title: 'AI chat & agent',
        html: 'Sign in with your <strong>ChatGPT</strong>, <strong>Claude</strong> or <strong>GitHub Copilot</strong> subscription — usage counts toward your provider’s plan. You can also use your own API key or run Ollama locally. <a href="%AI_PROVIDERS_URL%">See supported providers</a>.',
      },
      {
        title: 'Encryption',
        html: 'Per-note AES-256-GCM encryption with your passphrase. No backdoor, no plan required.',
      },
      {
        title: 'GitHub Sync',
        html: 'Sync between devices through your own private GitHub repo. Free, self-managed, yours.',
      },
      {
        title: 'CLI',
        html: 'The companion CLI reads and edits the same notes from your terminal — and from your coding agents.',
      },
    ],
    keep: {
      title: 'The plan adds, it never replaces',
      html: 'NoteFlow Cloud is a <strong>managed alternative</strong> to GitHub Sync for people who don’t want to run anything themselves. The free routes — GitHub Sync and the AI provider you choose — stay first-class and keep working exactly as they do today.',
    },
  },

  plans: {
    title: 'Plans & pricing',
    intro: [
      'There is one paid plan, NoteFlow Cloud, and you subscribe <strong>from inside the app</strong>: Settings → Subscription, monthly or annual. The checkout opens in your browser and payment is processed by <strong>Lemon Squeezy</strong>, our merchant of record.',
    ],
    perMonth: '/month',
    perYear: '/year',
    cards: [
      {
        name: 'Free',
        subtitle: 'The whole app, the AI included — no account needed',
        monthly: '€0',
        yearly: '€0',
      },
      {
        name: 'NoteFlow Cloud',
        subtitle: 'Encrypted managed sync',
        monthly: '€3.99',
        yearly: '€39.99',
      },
    ],
    note: 'Prices include VAT. The final price is always shown at checkout. Annual billing costs less than 12 months at the monthly price.',
  },

  ai: {
    badge: 'Free',
    title: 'AI — free with the provider you already have',
    intro: [
      'NoteFlow has no AI plan. The chat and the agent run on a provider you choose in Settings → AI, on the free app and with NoteFlow Cloud alike:',
    ],
    bullets: [
      '<strong>The easy way:</strong> under <strong>Your subscription</strong>, sign in with your <strong>ChatGPT</strong>, <strong>Claude</strong> or <strong>GitHub Copilot</strong> plan. No API key to create; usage counts toward that plan.',
      'Or paste your own API key — Anthropic, OpenAI, DeepSeek, OpenRouter and more — and pay the provider directly, at its prices.',
      'Or run a model locally with <strong>Ollama</strong>: no key, no account, and nothing ever leaves your machine.',
      'Requests go <strong>straight from your device to the provider you chose</strong>, never through NoteFlow’s servers. The semantic index stays on your machine, and sections marked <em>Hide from AI</em> and encrypted notes are never sent. <a href="%AI_PRIVACY_URL%">What the AI never sees</a>. If you connect NoteFlow Cloud to an AI app such as Claude, our server does decrypt and send what that app asks for.',
    ],
  },

  cloud: {
    badge: 'Available now',
    title: 'NoteFlow Cloud — encrypted note sync',
    intro: [
      '<strong>NoteFlow Cloud</strong> is managed sync: hands-off, automatic sync between devices, with none of the push/pull friction of a git-based flow.',
      'Your notes are <strong>encrypted in transit and at rest</strong>, and you choose the trust model: <strong>managed</strong> mode (the default — nothing to remember, sign in and it just syncs) or <strong>private end-to-end encryption</strong> (opt-in, unlocked with a passphrase plus recovery code, where not even the operator can read your notes).',
    ],
    bullets: [
      'Automatic sync across devices — no manual pushes, no waiting on a git flow.',
      'Two encryption modes: managed by default (zero secrets to keep), or opt into strict E2EE where the keys never leave your devices.',
      '<strong>Version history of every section</strong>, inside the app: earlier versions from the last 30 days are kept automatically, encrypted like your notes. Compare one with the current text and restore it with a click — your current text is saved to the history first.',
      'Monthly or annual subscription — <strong>€3.99/month or €39.99/year</strong>, VAT included, subscribed from inside the app (Settings → Subscription).',
      'Cloud switches itself on as soon as the payment goes through, and whenever you sign in to an account that has it — the first time, you just pick the encryption mode.',
      'For people who don’t want to create and manage a GitHub repo just to sync notes.',
    ],
    alt: {
      title: 'GitHub Sync stays free',
      html: 'The existing <strong>GitHub Sync</strong> against your own private repo keeps working and stays free — Cloud is a smoother alternative on top of it, not a replacement.',
    },
  },

  compare: {
    title: 'Free vs NoteFlow Cloud',
    intro: [
      'The plan only changes how your notes sync. Everything else is the same on both — and switching is never locked.',
    ],
    cols: {
      capability: 'Capability',
      free: 'Free',
      cloud: 'NoteFlow Cloud',
    },
    rows: [
      {
        capability: 'Note sync',
        free: '<strong>GitHub Sync</strong> with your own private repo',
        cloud: 'Automatic, encrypted sync (managed by default, or opt-in E2EE)',
      },
      {
        capability: 'Setup & upkeep',
        free: 'Connect your GitHub account and a private repo',
        cloud: 'None — subscribe in-app and it switches itself on',
      },
      {
        capability: 'Version history',
        free: 'The Git history of your repo, browsed on GitHub',
        cloud: 'Per section, inside the app — 30 days, compare and restore with a click',
      },
      {
        capability: 'AI chat & agent',
        free: 'Free with your own provider — your ChatGPT, Claude or Copilot subscription, an API key or Ollama',
        cloud: 'Same — the plan doesn’t include or change the AI',
      },
      {
        capability: 'Everything else',
        free: 'Editor, the Brain, encryption, stickies, CLI',
        cloud: 'Same',
      },
    ],
  },
};

export type PricingContent = typeof pricingEn;
