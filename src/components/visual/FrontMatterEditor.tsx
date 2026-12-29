import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { parseFrontMatterForm, serializeFrontMatterForm, type FrontMatterField, type FrontMatterForm } from '../../lib/frontMatterForm'

interface FrontMatterEditorProps {
  initial: string
  form: FrontMatterForm
  onCommit: (text: string) => void
  onCancel: () => void
  onEditSource: () => void
}

/** Front matter as a key/value form. Untouched fields are written back exactly as they were. */
export function FrontMatterEditor({ initial, form, onCommit, onCancel, onEditSource }: FrontMatterEditorProps): JSX.Element {
  const { t } = useTranslation()
  const [fields, setFields] = useState<FrontMatterField[]>(form.fields)
  const committed = useRef(false)

  const finish = (): void => {
    if (committed.current) return
    committed.current = true
    const next: FrontMatterForm = { ...form, fields }
    // Nothing changed: hand back the original text so odd spacing survives.
    const original = parseFrontMatterForm(initial)
    const same = original && JSON.stringify(original.fields) === JSON.stringify(fields)
    onCommit(same ? initial : serializeFrontMatterForm(next))
  }

  const update = (index: number, patch: Partial<FrontMatterField>): void =>
    setFields((current) => current.map((field, i) => (i === index ? { ...field, ...patch } : field)))

  return (
    <div
      className="vedit vedit--front"
      onKeyDown={(event) => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); committed.current = true; onCancel() }
        else if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); finish() }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) finish()
      }}
    >
      <div className="vedit__bar" onMouseDown={(event) => { if (!(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)) event.preventDefault() }}>
        <span className="vedit__tag">{t('visual.kind.frontmatter')}</span>
        <span className="vedit__spacer" />
        <button type="button" onClick={() => { committed.current = true; onCommit(serializeFrontMatterForm({ ...form, fields })); onEditSource() }}>{t('visual.frontMatter.source')}</button>
        <button type="button" className="vedit__done" onClick={finish}>{t('visual.done')}</button>
        <button type="button" onClick={() => { committed.current = true; onCancel() }}>{t('visual.cancel')}</button>
      </div>
      <div className="vfront">
        {fields.map((field, index) => (
          <div className="vfront__group" key={index}>
          <div className="vfront__row">
            <input
              className="vfront__key"
              value={field.key}
              placeholder={t('visual.frontMatter.key')}
              aria-label={t('visual.frontMatter.key')}
              onChange={(event) => update(index, { key: event.target.value })}
            />
            {field.items ? (
              <textarea
                className="vfront__value"
                rows={Math.max(2, field.items.length)}
                value={field.items.join('\n')}
                title={t('visual.frontMatter.listHint')}
                aria-label={t('visual.frontMatter.value')}
                onChange={(event) => update(index, { items: event.target.value.split('\n') })}
              />
            ) : (
              <input
                className="vfront__value"
                value={field.value}
                placeholder={t('visual.frontMatter.value')}
                aria-label={t('visual.frontMatter.value')}
                onChange={(event) => update(index, { value: event.target.value })}
              />
            )}
            {field.block === undefined && (
              <button type="button" title={t('visual.frontMatter.list')} aria-pressed={!!field.items} className={field.items ? 'is-on' : ''} onClick={() => update(index, field.items ? { items: null, value: field.items.join(', ') } : { items: field.value ? [field.value] : [''], value: '' })}>≣</button>
            )}
            <button type="button" title={t('visual.frontMatter.nested')} aria-pressed={field.block !== undefined} className={field.block !== undefined ? 'is-on' : ''} disabled={!!field.items} onClick={() => update(index, field.block === undefined ? { block: '  ' } : { block: undefined })}>⋮</button>
            <button type="button" title={t('visual.frontMatter.remove')} aria-label={t('visual.frontMatter.remove')} onClick={() => setFields((current) => current.filter((_, i) => i !== index))}>−</button>
          </div>
          {field.block !== undefined && (
            <textarea
              className="vfront__block"
              rows={Math.min(14, Math.max(2, field.block.split('\n').length))}
              value={field.block}
              spellCheck={false}
              title={t('visual.frontMatter.blockHint')}
              aria-label={t('visual.frontMatter.block')}
              onChange={(event) => update(index, { block: event.target.value })}
            />
          )}
          </div>
        ))}
        <button type="button" className="vfront__add" onClick={() => setFields((current) => [...current, { key: '', value: '', items: null }])}>+ {t('visual.frontMatter.add')}</button>
      </div>
    </div>
  )
}
