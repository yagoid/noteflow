import { modKey } from '../../lib/platform'
import { useEditorSettingsStore } from '../../stores/editorSettingsStore'
import { tf } from '../../i18n/format'
import { useT } from '../../i18n/useT'
import { settingsButtonClass } from './ui'
import { SpellcheckSetting } from './SpellcheckSetting'

export function EditorPanel() {
  const {
    fontSize, changeFontSize, resetFontSize, fontFamily, setFontFamily, readableWidth, setReadableWidth,
    showToc, setShowToc, moveCheckedToBottom, setMoveCheckedToBottom, showTaskProgress, setShowTaskProgress,
    noteClickOpens, setNoteClickOpens, toolbarMode, setToolbarMode,
  } = useEditorSettingsStore()
  const t = useT()
  // The progress rails live in the Readable column's margin: with Full width the
  // switch is disabled (dimmed, with the "Readable only" hint) but still shows the
  // stored value — drawn off, it read as if Full width had switched it off.

  return (
    <div className="settings-rows space-y-6">
      {/* Font size */}
      <section className="flex items-center justify-between gap-4">
        <div>
          <p className="text-xs font-mono font-medium text-text">{t.settings.editor.fontSize}</p>
          <p className="text-[11px] font-mono text-text-muted mt-1">{t.settings.editor.fontSizeHint}</p>
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          <button
            onClick={() => changeFontSize(-1)}
            className={`w-7 h-7 flex items-center justify-center rounded-lg ${settingsButtonClass}`}
            title={tf(t.settings.editor.decrease, { keys: `${modKey}+-` })}
          >−</button>
          <button
            onClick={resetFontSize}
            className={`w-12 h-7 text-center rounded-lg text-xs font-mono ${settingsButtonClass}`}
            title={tf(t.settings.editor.reset, { keys: `${modKey}+0` })}
          >{fontSize}px</button>
          <button
            onClick={() => changeFontSize(1)}
            className={`w-7 h-7 flex items-center justify-center rounded-lg ${settingsButtonClass}`}
            title={tf(t.settings.editor.increase, { keys: `${modKey}++` })}
          >+</button>
        </div>
      </section>

      {/* Font family */}
      <section className="flex items-center justify-between gap-4">
        <div>
          <p className="text-xs font-mono font-medium text-text">{t.settings.editor.editorFont}</p>
          <p className="text-[11px] font-mono text-text-muted mt-1">{t.settings.editor.editorFontHint}</p>
        </div>
        <button
          onClick={() => setFontFamily(fontFamily === 'mono' ? 'inter' : 'mono')}
          className="flex items-center gap-0.5 text-[11px] font-mono px-2 py-1 rounded-lg border border-border settings-btn bg-surface-2 text-text-muted hover:text-text transition-colors flex-shrink-0"
        >
          <span className={fontFamily === 'mono' ? 'text-text' : ''}>Mono</span>
          <span className="opacity-30 px-0.5">/</span>
          <span className={fontFamily === 'inter' ? 'text-text' : ''}>Inter</span>
        </button>
      </section>

      {/* Reading width */}
      <section className="flex items-center justify-between gap-4">
        <div>
          <p className="text-xs font-mono font-medium text-text">{t.settings.editor.contentWidth}</p>
          <p className="text-[11px] font-mono text-text-muted mt-1">{t.settings.editor.contentWidthHint}</p>
        </div>
        <button
          onClick={() => setReadableWidth(!readableWidth)}
          className="flex items-center gap-0.5 text-[11px] font-mono px-2 py-1 rounded-lg border border-border settings-btn bg-surface-2 text-text-muted hover:text-text transition-colors flex-shrink-0"
        >
          <span className={!readableWidth ? 'text-text' : ''}>{t.settings.editor.full}</span>
          <span className="opacity-30 px-0.5">/</span>
          <span className={readableWidth ? 'text-text' : ''}>{t.settings.editor.readable}</span>
        </button>
      </section>

      {/* Formatting toolbar: folded into the margin tag, or the row under the title (this device only) */}
      <section className="flex items-center justify-between gap-4">
        <div>
          <p className="text-xs font-mono font-medium text-text">{t.settings.editor.toolbar}</p>
          <p className="text-[11px] font-mono text-text-muted mt-1">{t.settings.editor.toolbarHint}</p>
        </div>
        <button
          onClick={() => setToolbarMode(toolbarMode === 'folded' ? 'pinned' : 'folded')}
          className="flex items-center gap-0.5 text-[11px] font-mono px-2 py-1 rounded-lg border border-border settings-btn bg-surface-2 text-text-muted hover:text-text transition-colors flex-shrink-0"
        >
          <span className={toolbarMode === 'folded' ? 'text-text' : ''}>{t.settings.editor.toolbarFolded}</span>
          <span className="opacity-30 px-0.5">/</span>
          <span className={toolbarMode === 'pinned' ? 'text-text' : ''}>{t.settings.editor.toolbarPinned}</span>
        </button>
      </section>

      {/* Spell check: switch + dictionaries (this device only) */}
      <SpellcheckSetting />

      {/* Floating table of contents */}
      <section className="flex items-center justify-between gap-4">
        <div>
          <p className="text-xs font-mono font-medium text-text">{t.settings.editor.toc}</p>
          <p className="text-[11px] font-mono text-text-muted mt-1">{t.settings.editor.tocHint}</p>
        </div>
        <button
          role="switch"
          aria-checked={showToc}
          aria-label={t.settings.editor.toc}
          onClick={() => setShowToc(!showToc)}
          title={showToc ? t.settings.editor.hideToc : t.settings.editor.showToc}
          className={`relative flex-shrink-0 w-9 h-5 rounded-full transition-colors ${
            showToc ? 'bg-text/70' : 'bg-surface-3 border border-border'
          }`}
        >
          <span
            className={`absolute top-[2px] w-4 h-4 bg-white rounded-full shadow transition-all duration-200 ${
              showToc ? 'left-[18px]' : 'left-[2px]'
            }`}
          />
        </button>
      </section>

      {/* Task lists: checked items go to the bottom */}
      <section className="flex items-center justify-between gap-4">
        <div>
          <p className="text-xs font-mono font-medium text-text">{t.settings.editor.moveChecked}</p>
          <p className="text-[11px] font-mono text-text-muted mt-1">{t.settings.editor.moveCheckedHint}</p>
        </div>
        <button
          role="switch"
          aria-checked={moveCheckedToBottom}
          aria-label={t.settings.editor.moveChecked}
          onClick={() => setMoveCheckedToBottom(!moveCheckedToBottom)}
          className={`relative flex-shrink-0 w-9 h-5 rounded-full transition-colors ${
            moveCheckedToBottom ? 'bg-text/70' : 'bg-surface-3 border border-border'
          }`}
        >
          <span
            className={`absolute top-[2px] w-4 h-4 bg-white rounded-full shadow transition-all duration-200 ${
              moveCheckedToBottom ? 'left-[18px]' : 'left-[2px]'
            }`}
          />
        </button>
      </section>

      {/* Task lists: progress rail in the left margin (Readable width only) */}
      <section className="flex items-center justify-between gap-4">
        <div>
          <p className={`text-xs font-mono font-medium text-text${readableWidth ? '' : ' opacity-50'}`}>{t.settings.editor.taskProgress}</p>
          <p className="text-[11px] font-mono text-text-muted mt-1">
            {readableWidth ? t.settings.editor.taskProgressHint : t.settings.editor.taskProgressReadableOnly}
          </p>
        </div>
        <button
          role="switch"
          aria-checked={showTaskProgress}
          aria-label={t.settings.editor.taskProgress}
          disabled={!readableWidth}
          onClick={() => setShowTaskProgress(!showTaskProgress)}
          className={`relative flex-shrink-0 w-9 h-5 rounded-full transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
            showTaskProgress ? 'bg-text/70' : 'bg-surface-3 border border-border'
          }`}
        >
          <span
            className={`absolute top-[2px] w-4 h-4 bg-white rounded-full shadow transition-all duration-200 ${
              showTaskProgress ? 'left-[18px]' : 'left-[2px]'
            }`}
          />
        </button>
      </section>

      {/* Sidebar click on a multi-section note: editor or note overview */}
      <section className="flex items-center justify-between gap-4">
        <div>
          <p className="text-xs font-mono font-medium text-text">{t.settings.editor.noteClickOpens}</p>
          <p className="text-[11px] font-mono text-text-muted mt-1">{t.settings.editor.noteClickOpensHint}</p>
        </div>
        <button
          onClick={() => setNoteClickOpens(noteClickOpens === 'overview' ? 'editor' : 'overview')}
          className="flex items-center gap-0.5 text-[11px] font-mono px-2 py-1 rounded-lg border border-border settings-btn bg-surface-2 text-text-muted hover:text-text transition-colors flex-shrink-0"
        >
          <span className={noteClickOpens === 'editor' ? 'text-text' : ''}>{t.settings.editor.noteClickEditor}</span>
          <span className="opacity-30 px-0.5">/</span>
          <span className={noteClickOpens === 'overview' ? 'text-text' : ''}>{t.settings.editor.noteClickOverview}</span>
        </button>
      </section>
    </div>
  )
}
