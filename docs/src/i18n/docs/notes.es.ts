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
    cli: 'El agente lee la nota con el CLI de NoteFlow, que viene con el instalador de Windows y el paquete .deb (necesita Node.js 18 o posterior); la versión de Microsoft Store no lo incluye.',
  },
  jsonLd: {
    publisher: 'NoteFlow',
  },
};
