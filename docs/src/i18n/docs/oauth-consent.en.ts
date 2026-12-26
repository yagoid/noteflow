// English copy for /oauth/consent, where someone lets an AI app read their notes, or edit them too (source of truth for
// the shape: `OauthConsentContent = typeof oauthConsentEn`, see oauth-consent.es.ts). Whoever reads
// it decides on it: every sentence has to be true of the server that answers the AI app.
// ConsentBody.astro fills %APP%, %COMPANY%, %EMAIL% and %HOST% (written by the script), %KNOWN_APPS%,
// %APPS_URL%, %APPS_ADDRESS% and %PRIVACY_URL%. App labels: src/i18n/en/ of the app.
export const oauthConsentEn = {
  meta: { title: 'Connect an AI app — NoteFlow', description: 'Choose whether an AI app can read your NoteFlow Cloud notes, or edit them too.' },
  langSwitch: { label: 'Español', aria: 'Ver en español' },

  email: {
    title: 'An AI app wants to use your notes',
    lede: 'Sign in to NoteFlow to see which app it is and choose what it can do. Signing in doesn’t give it permission yet.',
    appsTitle: 'AI apps connected to your notes',
    appsLede: 'Sign in to NoteFlow to see which apps can use your notes, and disconnect the ones you no longer want.',
    label: 'Your account’s email',
    send: 'Send me a code',
    haveCode: 'I already have a code',
    lost: 'Did Claude or another AI app send you here? Its request didn’t arrive. Go back to the app and connect NoteFlow again.',
  },
  code: {
    title: 'Check your email',
    lede: 'Type the code we send to <strong>%EMAIL%</strong>.',
    label: 'Code',
    submit: 'Continue',
    resend: 'Send another code',
    otherEmail: 'Use another email',
  },

  consent: {
    title: 'Let %APP% use your notes?',
    account: 'NoteFlow account: <strong>%EMAIL%</strong>',
    choice: 'What will it be able to do?',
    // The titles also name what each connected app can do, in the list of apps.
    read: {
      title: 'Read only',
      text: 'See the list of your notes in NoteFlow Cloud (title, tags, dates, group and folder), read them and search them.',
    },
    edit: {
      title: 'Read and edit',
      text: 'Also create notes and sections, add text and tasks, change or remove text and tick tasks. For 30 days you can go back to an earlier version, from the version history in the app.',
    },
    never: '<strong>Either way, it can’t</strong> delete notes, or see or change shared notes, what’s inside your encrypted notes or sections marked “Hide from AI”.',
    path: 'What it reads goes through NoteFlow’s server, which decrypts it, and reaches <strong>%COMPANY%</strong>, the company behind %APP%. So does this account’s email. From there on, %COMPANY%’s terms apply.',
    plan: 'You need the Cloud plan with <strong>Standard</strong> encryption. With <strong>Private</strong> encryption it doesn’t work, because NoteFlow can’t read your notes.',
    remove: 'You can disconnect it whenever you want at <a href="%APPS_URL%" target="_blank" rel="noopener">%APPS_ADDRESS%</a>.',
    warning: 'Allow it only if you’ve just connected NoteFlow from %APP% yourself. If someone sent you this link, don’t.',
    allow: 'Allow',
    deny: 'Don’t allow',
    otherAccount: 'Not your account? Choose “Don’t allow” and connect again from %APP%.',
  },
  again: {
    title: '%APP% already has your permission',
    lede: 'You gave it before, with the account <strong>%EMAIL%</strong>, and what you chose then still applies: read only, or read and edit. Continue to finish connecting it.',
    warning: 'Continue only if you’ve just connected NoteFlow from %APP% yourself. If someone sent you this link, close this page.',
    go: 'Continue to %APP%',
    remove: 'Want to change what it can do? Disconnect it at <a href="%APPS_URL%" target="_blank" rel="noopener">%APPS_ADDRESS%</a> and connect NoteFlow again from %APP%. If you don’t want it to use your notes any more, just disconnect it.',
  },
  leaving: { title: 'Going back to %APP%', lede: 'If it doesn’t open by itself, use the button.', go: 'Open %APP%' },

  stranger: {
    title: 'This app can’t be connected',
    lede: 'The permission would go to <strong>%HOST%</strong>, and that isn’t the address of any AI app NoteFlow works with. For now they are %KNOWN_APPS%.',
    warning: 'It may use the name of one you know: anyone can do that.',
    deny: 'Reject the request',
  },
  otherServer: {
    title: 'Another server is asking for your notes',
    lede: 'This request isn’t from NoteFlow’s connector. It comes from <strong>%HOST%</strong>, which would get the permission to use your notes.',
    warning: 'We’ve stopped it, and nothing has been shared. In your AI app, remove the connector that brought you here.',
  },
  notOurs: {
    title: 'This request isn’t valid',
    lede: 'It isn’t for NoteFlow’s connector, or it has expired. We haven’t given any permission. Go back to the AI app and connect NoteFlow again.',
  },
  rejected: { title: 'Request rejected', lede: 'We haven’t given that app any permission. You can close this page.' },
  expired: {
    title: 'This request is no longer valid',
    lede: 'It expired, or it was already answered. A request only lasts a few minutes: go back to the AI app and connect NoteFlow again.',
  },
  broken: {
    title: 'This address isn’t complete',
    lede: 'Part of the request is missing or was changed. Go back to the AI app and connect NoteFlow again.',
  },
  stopped: {
    title: 'We stopped here',
    lede: 'The permission was about to go to an address we didn’t expect, so we haven’t sent it. Check your connected apps, and disconnect the ones you don’t recognise.',
    link: 'See connected apps',
  },
  failed: { title: 'NoteFlow isn’t answering', lede: 'You’re signed in, but we couldn’t load the rest. Check your connection and try again.', retry: 'Try again' },

  apps: {
    title: 'AI apps connected to your notes',
    since: 'Since',
    noName: 'App without a name',
    disconnect: 'Disconnect',
    notes: 'Each app chooses the name you see here. Once disconnected, it can’t read or edit your notes any more, but it may keep what it already read. To change what it can do, disconnect it and connect NoteFlow again from the app.',
    empty: 'No app can read or edit your notes.',
  },

  noScript: { title: 'This page needs JavaScript', lede: 'Without it you can’t sign in or answer the request. Turn it on in your browser and reload the page.' },

  messages: {
    sending: 'Sending the code…',
    resent: 'We’ve sent you another code. The previous one no longer works.',
    checking: 'Checking…',
    answering: 'Sending your answer…',
    disconnecting: 'Disconnecting…',
    disconnected: 'Disconnected.',
    badEmail: 'That email isn’t right. Check it.',
    noAccount: 'There’s no NoteFlow account with that email. In the app, you’ll find yours in Settings → Account.',
    emptyCode: 'Type the code from the email.',
    badCode: 'That code is wrong or has expired. Check it or ask for another one.',
    rate: 'Too many attempts. Wait a minute and try again.',
    signInAgain: 'Your session has ended. Sign in again.',
    network: 'We couldn’t connect. Check your connection and try again.',
    failed: 'NoteFlow couldn’t do it. Try again in a moment.',
  },
  privacy: 'This page doesn’t save your session: it ends when you leave. <a href="%PRIVACY_URL%" target="_blank" rel="noopener">Privacy</a>',
};

export type OauthConsentContent = typeof oauthConsentEn;
