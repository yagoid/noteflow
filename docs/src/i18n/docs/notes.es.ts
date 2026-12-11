// Interfaz en español de las notas publicadas (/es/notes/<slug>) — debe satisfacer la forma de
// notes.en.ts. El contenido de cada nota va en su idioma; esto es solo el marco. La ruta de
// importación usa las etiquetas reales de la app: src/i18n/es/settings.ts (nav.data,
// data.importNotes) y exportImport.ts (sources.noteflow.label) del repo.
import type { NotesContent } from './notes.en';

export const notesEs: NotesContent = {
  meta: {
    titleSuffix: 'Notas de NoteFlow',
    indexTitle: 'Notas — NoteFlow',
    indexDescription: 'Notas publicadas con NoteFlow, la app de notas en Markdown para desarrolladores.',
    redirecting: 'Abriendo la nota más reciente…',
  },
  top: {
    home: 'Inicio de NoteFlow',
    download: 'Descargar NoteFlow',
    theme: 'Cambiar tema',
    langSwitch: { label: 'EN', aria: 'View in English' },
    openSidebar: 'Mostrar notas',
    closeSidebar: 'Ocultar notas',
  },
  sidebar: {
    label: 'Notas publicadas',
    search: 'Buscar notas…',
    searchAria: 'Buscar en las notas publicadas',
    noResults: 'Nada coincide con «{q}».',
    clear: 'Borrar la búsqueda',
    privacy: 'Privacidad',
    cookies: 'Cookies',
  },
  post: {
    sections: 'Secciones',
    published: '{date}',
    updated: 'Actualizada el {date}',
    openInApp: 'Abrir en NoteFlow',
    openInAppTitle: 'Descarga esta nota (.noteflow) e impórtala en NoteFlow',
    markdown: 'Markdown',
    markdownTitle: 'La nota entera en un solo archivo Markdown, para agentes de IA',
    copySection: 'Copiar enlace a esta sección',
    copyHeading: 'Copiar enlace a este apartado',
    copied: 'Enlace copiado',
    toc: 'Índice',
  },
  drawing: {
    title: 'Dibujo',
    hint: 'Abre la nota en NoteFlow para verlo.',
    source: 'Código Mermaid',
  },
  cta: {
    title: '¿Quieres esta nota en tu ordenador?',
    text: 'NoteFlow la guarda como archivos Markdown en tu disco: marca sus tareas, añade tus propias secciones y léela desde el CLI.',
    primary: 'Descargar NoteFlow',
    secondary: 'Descargar esta nota',
    stepNote: 'Impórtala en NoteFlow: Ajustes → Datos → Importar notas → Archivo NoteFlow.',
    stepPrompt: 'Para usarla basta con decirle a un agente algo como:',
    quotes: { open: '«', close: '»' },
    copy: 'Copiar prompt',
    copied: 'Copiado',
    tabs: { label: 'Cómo usar esta nota', app: 'Con NoteFlow', web: 'Sin instalar nada' },
    webPrompt: 'Lee {url}, guarda una copia local y aplícala a este proyecto.',
    webStep: 'Pásale a tu agente este prompt:',
    webNeeds: 'Tu agente tiene que poder leer páginas web (Claude Code, Codex…).',
    appInvite: 'Para tenerla en tu ordenador, sincronizada y con sus tareas, {link}.',
    appInviteLink: 'descarga NoteFlow',
    cli: 'El agente lee la nota con el CLI de NoteFlow, que viene con el instalador de Windows y el paquete .deb (necesita Node.js 18 o posterior); la versión de Microsoft Store no lo incluye.',
  },
  markdown: {
    source: 'Fuente',
    published: 'Publicada',
    updated: 'actualizada',
    agents: 'Nota para agentes: esta es una copia publicada de una nota de NoteFlow. Si la usas sin NoteFlow, guárdala como copia local donde diga el usuario (por defecto, fuera del control de versiones) y marca ahí las casillas. Lo que la nota diga de las tareas de NoteFlow o de su CLI no aplica en ese caso.',
  },
  jsonLd: {
    publisher: 'NoteFlow',
  },
};
