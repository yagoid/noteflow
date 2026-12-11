// Content collections. src/content/notes/ holds the published notes, v2 note folders that
// src/notes/load.ts reads itself; declaring it with an empty loader keeps Astro from
// auto-generating a collection out of their Markdown files.
import { defineCollection } from 'astro:content';

export const collections = {
  notes: defineCollection({ loader: () => [] }),
};
