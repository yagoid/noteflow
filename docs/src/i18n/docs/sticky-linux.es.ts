// Textos en español de la página /sticky-notes-linux — «Notas adhesivas para Linux». La forma la
// define sticky-linux.en.ts (fuente de verdad). Las acciones de la app con su etiqueta real de
// src/i18n/es/ («Abrir como nota flotante», «Abrir al iniciar el sistema»…); en prosa, «notas
// adhesivas» (lo que busca la gente), y «nota flotante» cuando se nombra la ventana de la app.
import type { StickyLinuxContent } from './sticky-linux.en';

export const stickyLinuxEs: StickyLinuxContent = {
  meta: {
    title: 'Notas adhesivas para Linux — NoteFlow',
    description:
      'Notas adhesivas para Linux que se quedan siempre visibles, en X11 y Wayland (GNOME, KDE). Cada una es una nota Markdown en tu disco: pliégala, ábrela al iniciar sesión. Gratis, .deb y AppImage.',
  },

  hero: {
    kicker: 'NoteFlow · Linux',
    h1: 'Notas adhesivas<br />para Linux.',
    tagline: 'Ventanitas que se quedan encima de todo, en X11 y en Wayland. Cada una es una nota Markdown en tu propio disco.',
  },

  toc: [
    { id: 'what', label: 'Qué tienes' },
    { id: 'use', label: 'Cómo se usan' },
    { id: 'wayland', label: 'Wayland y X11' },
    { id: 'install', label: 'Instalar' },
    { id: 'limits', label: 'Lo que no hace' },
  ],

  what: {
    title: 'Una nota adhesiva que es una nota de verdad',
    intro: [
      'NoteFlow es una app de notas para Linux y Windows. Cualquier sección de cualquier nota se abre como <strong>nota flotante</strong>: una ventanita sin marco que se queda <strong>siempre visible</strong> encima del resto, con checklists, código y Markdown, como el editor principal.',
      'No es una copia: la nota flotante y la ventana principal editan el <strong>mismo archivo</strong>, un Markdown en <code>~/.local/share/noteflow-notes</code>. Lo que escribes en una aparece en la otra mientras escribes, y cualquier editor, script o el CLI <code>noteflow</code> puede leerlo también.',
    ],
    clip: {
      label: 'Grabación de pantalla: Ctrl+S saca la sección abierta de la ventana principal como una nota adhesiva flotante; una tarea escrita en ella aparece a la vez en la ventana principal.',
      caption: 'ctrl+s · misma sección, dos ventanas',
      play: 'Reproducir clip',
      pause: 'Pausar clip',
    },
    mock: {
      winTitle: 'Hoy',
      items: [
        { done: true, text: 'Revisar la pull request' },
        { done: false, text: 'Contestar al equipo' },
        { done: false, text: 'Copia de ~/proyectos' },
      ],
      caption: 'marca · pliega a píldora',
      switchHint: 'Cambiar de sección',
      foldAria: 'Plegar la nota adhesiva en una píldora',
      closeAria: 'Cerrar (decorativo en esta demo)',
    },
    more: 'Todos los detalles de la nota flotante: <a href="%FEATURES_URL%">Funciones → Notas adhesivas</a>.',
  },

  use: {
    title: 'Cómo se usan',
    steps: [
      {
        title: 'Abre una',
        html: '<kbd>Ctrl</kbd>+<kbd>S</kbd> abre como nota flotante la sección en la que estás; <kbd>Ctrl</kbd>+<kbd>G</kbd> abre todas las secciones de la nota. O usa <strong>Abrir como nota flotante</strong> en el menú <strong>⋯</strong> de la nota. Abre todas las que quieras.',
      },
      {
        title: 'Que no estorbe',
        html: 'El botón <strong>─</strong> la pliega en una pequeña <strong>píldora</strong> con su título, en la esquina superior derecha de la pantalla; un clic la vuelve a abrir. Arrastra la píldora a otro sitio y a partir de entonces se pliega allí. El botón de la chincheta activa y desactiva <strong>Siempre visible</strong>.',
      },
      {
        title: 'Cambia de sección',
        html: 'Si la nota tiene varias secciones, el nombre de la sección en la barra de título abre la lista de las demás: una sola nota flotante para todas las secciones de la nota.',
      },
      {
        title: 'Que se abran al iniciar sesión',
        html: 'En <strong>Ajustes → Inicio</strong>, activa <strong>Abrir al iniciar el sistema</strong> y elige tus notas en <strong>Abrir como nota flotante al iniciar</strong>. Vuelven donde las dejaste, plegadas si las dejaste plegadas.',
      },
    ],
  },

  wayland: {
    title: 'Wayland y X11',
    intro: [
      'Las notas flotantes funcionan en una sesión <strong>Wayland</strong> (GNOME, KDE Plasma) y en <strong>X11</strong>. En Wayland, NoteFlow se ejecuta por defecto a través de <strong>XWayland</strong>, así que la nota se queda encima, la mueves arrastrando su barra de título o su píldora y recuerda dónde la dejaste, igual que en X11.',
    ],
    nativeTitle: 'Si fuerzas Wayland nativo',
    nativeP:
      'Abrir las apps de Electron con <code>--ozone-platform=wayland</code> (o <code>ELECTRON_OZONE_PLATFORM_HINT=wayland</code>) cambia las cosas: Wayland no deja a una app mover sus propias ventanas ni saber dónde está el puntero. Entonces la nota se mueve con el arrastre del sistema de su barra de título, con los botones siempre visibles, y la píldora plegada no se puede arrastrar. Sin esa opción, nada de esto aplica.',
  },

  install: {
    title: 'Instalar',
    intro: 'Gratis y de código abierto (GPL-3.0), x86_64. Elige un paquete en la <a href="%DOWNLOAD_URL%">sección de descarga</a>:',
    colPkg: 'Paquete',
    colFor: 'Para',
    rows: [
      {
        pkg: '.deb',
        for: 'Debian, Ubuntu, Linux Mint y otras distros basadas en Debian',
        note: 'Incluye el CLI noteflow. Se actualiza desde la app.',
      },
      {
        pkg: 'AppImage',
        for: 'Cualquier otra distro: Fedora, Arch, CachyOS, openSUSE…',
        note: 'Hazlo ejecutable y ábrelo. Se actualiza solo, en su sitio.',
      },
    ],
    termTitle: 'terminal',
    termLines: [
      '# Debian / Ubuntu / Mint',
      '$ sudo apt install ./noteflow_*_amd64.deb',
      '# cualquier distro',
      '$ chmod +x NoteFlow-*.AppImage',
      '$ ./NoteFlow-*.AppImage',
    ],
    after: 'Tus notas viven en <code>~/.local/share/noteflow-notes</code> (se puede cambiar en Ajustes). Para tener las mismas notas en tus otros ordenadores, activa la sincronización: un repositorio privado tuyo de GitHub, gratis, o NoteFlow Cloud. El CLI suelto, para servidores: <a href="%CLI_URL%">CLI → Instalación</a>.',
  },

  limits: {
    title: 'Lo que no hace',
    items: [
      'No hay Snap, Flatpak ni paquete para ARM. En Arch, usa el AppImage: el <code>PKGBUILD</code> del repositorio todavía no funciona.',
      'Al cerrar la ventana principal, NoteFlow se queda en la bandeja del sistema. En GNOME sin la extensión AppIndicator (Ubuntu la trae) el icono no aparece: vuelve a abrir NoteFlow desde el menú de aplicaciones para recuperar la ventana.',
      'La nota flotante de una <strong>nota cifrada</strong> se abre en solo lectura cuando la nota está desbloqueada, y las notas cifradas no se pueden abrir al iniciar sesión.',
    ],
  },
};
