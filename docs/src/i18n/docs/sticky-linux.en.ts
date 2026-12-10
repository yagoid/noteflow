// English copy for the /sticky-notes-linux docs page — "Sticky notes for Linux" (source of truth
// for the shape: `StickyLinuxContent = typeof stickyLinuxEn`, see sticky-linux.es.ts). An SEO gap
// page: short, it answers one search ("sticky notes for Linux" / "notas adhesivas para Linux");
// the full detail of the sticky window stays in /features#sticky, which it links to.
// Facts come from `.agents/skills/noteflow-features/references/desktop.md` (Ventana sticky,
// Startup settings, System tray),
// electron/main.ts (needsSystemDrag: native Wayland; applyLoginItemSettings: ~/.config/autostart)
// and the release artefacts (.deb amd64 + AppImage, see `.agents/context/release.md` § "Artefactos"). UI names are
// the app's labels: src/i18n/en/{noteMenu,sticky,settings}.ts. Strings with inline HTML are
// rendered with `set:html` in StickyLinuxPage.astro; %FEATURES_URL%, %DOWNLOAD_URL% and %CLI_URL%
// are filled in there.

export const stickyLinuxEn = {
  meta: {
    title: 'Sticky notes for Linux — NoteFlow',
    description:
      'Sticky notes for Linux that stay on top, on X11 and Wayland (GNOME, KDE). Each one is a Markdown note on your disk: fold it to a pill, open it at login. Free, .deb and AppImage.',
  },

  hero: {
    kicker: 'NoteFlow · Linux',
    h1: 'Sticky notes<br />for Linux.',
    tagline: 'Small windows that stay on top of everything, on X11 and Wayland. Each one is a Markdown note on your own disk.',
  },

  toc: [
    { id: 'what', label: 'What you get' },
    { id: 'use', label: 'How to use them' },
    { id: 'wayland', label: 'Wayland and X11' },
    { id: 'install', label: 'Install' },
    { id: 'limits', label: 'What it doesn’t do' },
  ],

  what: {
    title: 'A sticky note that is a real note',
    intro: [
      'NoteFlow is a notes app for Linux and Windows. Any section of any note opens as a <strong>sticky note</strong>: a small frameless window that stays <strong>always on top</strong> of your other windows, with checklists, code and Markdown, like the main editor.',
      'It is not a copy: the sticky and the main window edit the <strong>same file</strong>, a Markdown file in <code>~/.local/share/noteflow-notes</code>. What you type in one shows up in the other as you type, and any editor, script or the <code>noteflow</code> CLI can read it too.',
    ],
    // The same clip as /features#sticky (public/clips/windows.<lang>.*).
    clip: {
      label: 'Screen recording: Ctrl+S pops the open section out of the main window as a floating sticky note; a task typed in the sticky appears in the main window at the same time.',
      caption: 'ctrl+s · same section, two windows',
      play: 'Play clip',
      pause: 'Pause clip',
    },
    // The interactive demo sticky (StickyMock.astro, as in /features#sticky).
    mock: {
      winTitle: 'Today',
      items: [
        { done: true, text: 'Review the pull request' },
        { done: false, text: 'Reply to the team' },
        { done: false, text: 'Back up ~/projects' },
      ],
      caption: 'tick · fold to pill',
      switchHint: 'Switch section',
      foldAria: 'Fold the sticky note into a pill',
      closeAria: 'Close (decorative in this demo)',
    },
    more: 'Every detail of the sticky window: <a href="%FEATURES_URL%">Features → Sticky notes</a>.',
  },

  use: {
    title: 'How to use them',
    steps: [
      {
        title: 'Open one',
        html: '<kbd>Ctrl</kbd>+<kbd>S</kbd> opens the section you are in as a sticky; <kbd>Ctrl</kbd>+<kbd>G</kbd> opens all the sections of the note. Or use <strong>Open as Sticky Note</strong> in the note’s <strong>⋯</strong> menu. Open as many as you want.',
      },
      {
        title: 'Keep it out of the way',
        html: 'The <strong>─</strong> button folds it into a small <strong>pill</strong> with its title, in the top-right corner of the screen; a click opens it again. Drag the pill somewhere else and it folds there from then on. The pin button turns <strong>Always on top</strong> off and on.',
      },
      {
        title: 'Switch sections',
        html: 'If the note has several sections, the section name in the title bar opens a list of the others: one sticky, every section of the note.',
      },
      {
        title: 'Open them when you log in',
        html: 'In <strong>Settings → Startup</strong>, turn on <strong>Launch on system startup</strong> and choose your stickies in <strong>Open as sticky at startup</strong>. They come back where you left them, folded if you left them folded.',
      },
    ],
  },

  wayland: {
    title: 'Wayland and X11',
    intro: [
      'The stickies work in a <strong>Wayland</strong> session (GNOME, KDE Plasma) and in <strong>X11</strong>. On Wayland, NoteFlow runs through <strong>XWayland</strong> by default, so a sticky stays on top, you move it by dragging its title bar or its pill, and it remembers where you left it, as on X11.',
    ],
    nativeTitle: 'If you force native Wayland',
    nativeP:
      'Launching Electron apps with <code>--ozone-platform=wayland</code> (or <code>ELECTRON_OZONE_PLATFORM_HINT=wayland</code>) changes things: Wayland doesn’t let an app move its own windows or know where the pointer is. The sticky then moves with the system drag of its title bar, with the buttons always visible, and the folded pill can’t be dragged. Without that flag, none of this applies.',
  },

  install: {
    title: 'Install',
    intro: 'Free and open source (GPL-3.0), x86_64. Pick a package on the <a href="%DOWNLOAD_URL%">download section</a>:',
    colPkg: 'Package',
    colFor: 'For',
    rows: [
      {
        pkg: '.deb',
        for: 'Debian, Ubuntu, Linux Mint and other Debian-based distros',
        note: 'Includes the noteflow CLI. Updates from the app.',
      },
      {
        pkg: 'AppImage',
        for: 'Any other distro: Fedora, Arch, CachyOS, openSUSE…',
        note: 'Make it executable and run it. It updates itself in place.',
      },
    ],
    termTitle: 'terminal',
    termLines: [
      '# Debian / Ubuntu / Mint',
      '$ sudo apt install ./noteflow_*_amd64.deb',
      '# any distro',
      '$ chmod +x NoteFlow-*.AppImage',
      '$ ./NoteFlow-*.AppImage',
    ],
    after: 'Your notes live in <code>~/.local/share/noteflow-notes</code> (you can change it in Settings). To have the same notes on your other computers, turn on sync: a private GitHub repo of your own, free, or NoteFlow Cloud. The CLI on its own, for servers: <a href="%CLI_URL%">CLI → Install</a>.',
  },

  limits: {
    title: 'What it doesn’t do',
    items: [
      'There is no Snap, Flatpak or package for ARM. On Arch, use the AppImage: the <code>PKGBUILD</code> in the repo doesn’t work yet.',
      'Closing the main window hides NoteFlow in the tray. On GNOME without the AppIndicator extension (Ubuntu ships it) the tray icon doesn’t show: open NoteFlow again from your app menu to bring the window back.',
      'A sticky of an <strong>encrypted note</strong> opens read-only once the note is unlocked, and encrypted notes can’t open at login.',
    ],
  },
};

export type StickyLinuxContent = typeof stickyLinuxEn;
