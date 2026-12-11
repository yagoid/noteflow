import { useEffect, useRef } from 'react'
import { Link } from 'lucide-react'
import { useT } from '../../i18n/useT'
import { pressProps, type BlockItem, type LinkInput, type ToolItem } from './toolbarItems'
import './editorToolbar.css'

// The pieces both forms of the formatting toolbar draw (EditorToolbar.tsx, ToolbarLineTag.tsx);
// their actions come from toolbarItems.ts.

/** One cell of a group: icon only, its name in the tooltip. */
export function ToolCell({ item }: { item: ToolItem }) {
  const { Icon } = item
  return (
    <button
      type="button"
      {...pressProps(item.action)}
      title={item.title}
      aria-label={item.title}
      aria-pressed={item.active === undefined ? undefined : item.active}
      className={`ftb-cell${item.active ? ' is-on' : ''}`}
    >
      <Icon size={15} />
    </button>
  )
}

/** The line types with their names: the folded card's column and the narrow row's dropdown. */
export function BlockList({ blocks, onPick }: { blocks: BlockItem[]; onPick?: () => void }) {
  return (
    <div className="ftb-list" role="group">
      {blocks.map(({ id, Icon, title, name, action, active }) => (
        <button
          key={id}
          type="button"
          {...pressProps(() => { action(); onPick?.() })}
          title={title}
          aria-label={title}
          aria-pressed={active}
          className={`ftb-item${active ? ' is-on' : ''}`}
        >
          <Icon size={13} />
          <span>{name}</span>
        </button>
      ))}
    </div>
  )
}

/** The URL field opened by the link button (Enter sets it, Escape gives up). */
export function LinkField({ link, className = '' }: { link: LinkInput; className?: string }) {
  if (!link.open) return null
  return <LinkFieldOpen link={link} className={className} />
}

function LinkFieldOpen({ link, className }: { link: LinkInput; className: string }) {
  const t = useT()
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])
  return (
    <div className={`ftb-link ${className}`}>
      <Link size={11} className="text-text-muted flex-shrink-0" />
      <input
        ref={inputRef}
        type="url"
        value={link.url}
        onChange={(e) => link.setUrl(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); link.commit() }
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); link.cancel() }
        }}
        placeholder="https://..."
        className="flex-1 min-w-0 bg-transparent text-xs font-mono text-text placeholder-text-muted/40 outline-none caret-text"
      />
      <button
        type="button"
        onMouseDown={(e) => { e.preventDefault(); link.commit() }}
        className="text-xs font-mono text-text/70 hover:text-text transition-colors px-1"
      >
        {t.editor.toolbar.set}
      </button>
      <button
        type="button"
        onMouseDown={(e) => { e.preventDefault(); link.cancel() }}
        className="text-xs font-mono text-text-muted hover:text-text transition-colors"
      >
        ✕
      </button>
    </div>
  )
}
