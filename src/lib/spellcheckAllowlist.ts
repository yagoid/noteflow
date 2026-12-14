// Spell check: words the note editor never marks (lib/spellcheckScope.ts), in any case and
// place, with simple plurals (-s, -es). The user's own dictionary is left alone.
//
// Criterion: words a developer writes every day that a dictionary may not accept: names and
// terms no dictionary has, plus everyday English tech words (prompt, skill, workflow…), which
// are only covered while an English dictionary is on — not in a hand-picked list without it,
// nor on macOS, where the system picks one language per text. Never a word that could be a real slip of a common Spanish or English
// word (`debian` → «debían», `vue` → «fue», `deno` → «debo», `ios` → «los», `toml` → «tomo»
// stay out); a name written with capitals (iOS, Vue, TOML) is already skipped by its case.
// Lower case only; one word per entry (no spaces). Context: `.agents/context/editor/spellcheck.md`.

const CATEGORIES: Record<string, string> = {
  app: 'noteflow excalidraw',
  platforms: `github gitlab bitbucket npm pnpm yarn pypi homebrew winget flathub flatpak appimage docker
    kubernetes kubectl vercel netlify cloudflare supabase firebase stripe figma canva notion obsidian slack
    discord telegram whatsapp youtube linkedin reddit bluesky mastodon twitch steam raycast powertoys
    chatgpt openai anthropic claude gemini copilot perplexity ollama huggingface midjourney`,
  systems: `linux ubuntu fedora macos ipados android windows wsl powershell bash zsh vscode neovim vim
    jetbrains intellij xcode`,
  tech: `javascript typescript nodejs golang kotlin python rust swift react nextjs astro tailwind electron
    tauri svelte angular graphql json yaml markdown regex sql sqlite postgres postgresql mysql mongodb
    redis webhook websocket oauth jwt api sdk llm mcp rag saas devops frontend backend fullstack endpoint
    localhost runtime middleware framework dataset embedding token prompt skill plugin chatbot workflow`,
  work: `dashboard roadmap backlog kanban standup onboarding feedback startup freelance newsletter podcast
    hashtag influencer branding`,
  // Development anglicisms as Spanish writes them, the ones marked most.
  anglicisms: `commit commitear commiteado commiteada pushear pusheado pusheada mergear mergeado mergeada
    deploy deployar deployado deployada debuggear debugear testear testeado testeada loguear loguearse
    logueado logueada linkear linkeado linkeada clickear clicar scrollear refactor refactorizar
    refactorizado refactorizada hardcodear hardcodeado hardcodeada bug issue repo branch rebase checkout
    stash backup setup login logout email online offline link click scroll sprint release feature fix
    hotfix changelog readme gitignore`,
}

export const SPELLCHECK_ALLOWLIST: ReadonlySet<string> = new Set(
  Object.values(CATEGORIES).flatMap((words) => words.split(/\s+/).filter(Boolean)),
)

/** Is the word one the checker must leave alone? Any case; a plural in -s or -es too. */
export function allowlisted(word: string): boolean {
  const w = word.toLowerCase()
  return SPELLCHECK_ALLOWLIST.has(w)
    || (w.endsWith('s') && SPELLCHECK_ALLOWLIST.has(w.slice(0, -1)))
    || (w.endsWith('es') && SPELLCHECK_ALLOWLIST.has(w.slice(0, -2)))
}
