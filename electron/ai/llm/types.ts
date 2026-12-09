// Shared LLM types for the chat / second-brain subsystem (Phase 3).
// Everything here runs in the MAIN process — the API key never reaches the renderer.
import type { LlmImpl } from './presets'

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

/** Per-preset stored state (each provider keeps its own key/model/baseUrl). */
export interface LlmPresetState {
  /** Digest of the local Claude account and workspace that the user explicitly linked. */
  claudeAccount?: string
  baseUrl?: string
  model?: string
  encryptedApiKey?: string
}

/** Persisted config (settings.aiLlm). Keys are stored encrypted, one per preset. */
export interface LlmConfigStored {
  active: string                                  // selected preset id
  byPreset: Record<string, LlmPresetState>
  /**
   * Last NON-managed preset that was active before switching to `noteflow`
   * (see withActiveProvider). Lets a sign-out revert the assistant to the
   * provider the user actually had, instead of the generic default.
   */
  lastByoProvider?: string
  /**
   * The user turned the assistant off (Settings → AI → "Off"): the chat, the profile generator
   * and every button that leads to them are hidden, and main refuses ai:chat / ai:profile-generate.
   * `active` and every preset's own config are KEPT, so turning it back on restores them as they
   * were. Only an explicit choice clears it (ai:llm-set-config with `active` or `disabled: false`);
   * the automatic switches of account transitions (withActiveProvider) leave it alone.
   */
  disabled?: boolean
}

/** What kinds of attachments the active provider can ingest natively (no local processing). */
export interface ProviderCapabilities {
  images: boolean
  pdf: boolean
}

/** Renderer-safe view of the ACTIVE preset — never carries the key. */
export interface LlmConfigPublic {
  subscriptionLinked?: boolean
  subscriptionRevision?: number
  active: string
  model: string
  baseUrl: string
  hasKey: boolean
  configured: boolean
  capabilities: ProviderCapabilities
  /**
   * The stored lastByoProvider, only when it is a known non-managed preset
   * (byoFallbackProvider's check). Lets Settings → AI preselect the provider the
   * user had before NoteFlow AI in the "Your provider" card instead of the default.
   * MIRROR: LlmConfigPublic in src/types/index.ts.
   */
  lastByoProvider?: string
  /** The assistant is turned off (LlmConfigStored.disabled). Independent of `configured`. */
  disabled?: boolean
}

/** Resolved config handed to a provider (key in clear; in-memory only). */
export interface ResolvedLlmConfig {
  claudeAccount?: string
  impl: LlmImpl
  model: string
  baseUrl: string
  apiKey: string
}

/**
 * A document/image passed to the model NATIVELY (the app never extracts text itself).
 * `data` is base64 with no `data:` prefix. Text files (.txt/.md) are NOT attachments —
 * they get inlined into the prompt text upstream.
 */
export interface Attachment {
  kind: 'pdf' | 'image'
  mediaType: string
  data: string
}

export interface ChatOptions {
  system?: string
  messages: ChatMessage[]
  signal?: AbortSignal
  maxTokens?: number
  /** Attached to the (single) user message when present. */
  attachments?: Attachment[]
}

// ── Tool calling (agentic chat) ─────────────────────────────────────────────
// Provider-agnostic shapes. Anthropic and OpenAI-compatible each map these to
// their native tool format; the agentic loop in main stays provider-neutral.

/** Declarative tool the model may call. `inputSchema` is a JSON Schema object. */
export interface ToolSchema {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

/** A tool invocation the model produced. */
export interface ToolCall {
  id: string
  name: string
  input: Record<string, unknown>
}

/** The outcome of executing a ToolCall, fed back to the model on the next turn. */
export interface ToolResult {
  toolCallId: string
  content: string
  isError?: boolean
}

/**
 * Opaque reasoning blocks of an OpenAI-compatible gateway (OpenRouter's
 * `reasoning_details`: reasoning.text / reasoning.summary / reasoning.encrypted, with
 * provider signatures). Never inspected — only collected from the stream and sent back.
 */
export type ReasoningDetail = Record<string, unknown>

/** Internal multi-turn message model that carries tool turns across providers. */
export type AgentMessage =
  | { role: 'user'; content: string; attachments?: Attachment[] }
  | {
      role: 'assistant'
      content: string
      toolCalls?: ToolCall[]
      /**
       * Reasoning the model produced in the turn that made these tool calls, re-sent
       * verbatim when the turn is fed back (OpenAI-compatible provider only; set only
       * when the stream carried some). With reasoning + tools, OpenRouter recommends —
       * and some providers (DeepSeek / Anthropic thinking) require — getting it back.
       */
      reasoningDetails?: ReasoningDetail[]
    }
  | { role: 'tool'; results: ToolResult[] }

export interface AgentTurnOptions {
  system?: string
  messages: AgentMessage[]
  tools?: ToolSchema[]
  signal?: AbortSignal
  maxTokens?: number
}

export interface AgentTurnResult {
  /** Visible assistant text streamed this turn. */
  text: string
  /** Tools the model asked to run; empty array means the turn is final. */
  toolCalls: ToolCall[]
  /** `reasoning_details` accumulated from the stream — present only when non-empty. */
  reasoningDetails?: ReasoningDetail[]
}

export interface LlmProvider {
  /** Stream a plain text completion (no tools). Calls onDelta per chunk. */
  chat(opts: ChatOptions, onDelta: (text: string) => void): Promise<void>
  /** Stream one agentic turn: emits text via onDelta and returns any tool calls. */
  streamTurn(opts: AgentTurnOptions, onDelta: (text: string) => void): Promise<AgentTurnResult>
  /** List model ids available to this provider (best-effort). */
  listModels(): Promise<string[]>
  /** Lightweight connectivity/credentials check. */
  test(): Promise<{ ok: boolean; error?: string }>
}
