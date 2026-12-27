import { describe, expect, it } from 'vitest'
import { COMMANDS, acceleratorFromEvent, buildBindings, canonicalAccelerator, conflictsFor, formatAccelerator, fuzzyScore, matchCommand, shortcutsFor } from '../src/lib/commands'

const ev = (key: string, mods: Partial<{ ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean }> = {}, code = '') => ({
  key, code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods
})

describe('command registry', () => {
  it('has unique ids and no default shortcut collisions', () => {
    expect(new Set(COMMANDS.map((c) => c.id)).size).toBe(COMMANDS.length)
    const seen = new Map<string, string>()
    for (const command of COMMANDS) {
      for (const accelerator of command.shortcuts) {
        const key = canonicalAccelerator(accelerator)
        expect(seen.get(key), `${command.id} vs ${seen.get(key)} on ${key}`).toBeUndefined()
        seen.set(key, command.id)
      }
    }
  })

  it('matches key events to commands', () => {
    const bindings = buildBindings()
    expect(matchCommand(ev('s', { ctrlKey: true }), bindings)).toBe('file.save')
    expect(matchCommand(ev('S', { ctrlKey: true, shiftKey: true }), bindings)).toBe('file.saveAs')
    expect(matchCommand(ev('p', { metaKey: true, shiftKey: true }), bindings)).toBe('app.palette')
    expect(matchCommand(ev('F3'), bindings)).toBe('edit.findNext')
    expect(matchCommand(ev('F3', { shiftKey: true }), bindings)).toBe('edit.findPrevious')
    expect(matchCommand(ev('x'), bindings)).toBeNull()
  })

  it('is layout independent for digits and punctuation', () => {
    const bindings = buildBindings()
    expect(matchCommand(ev('&', { ctrlKey: true, shiftKey: true }, 'Digit7'), bindings)).toBe('format.numberedList')
    expect(matchCommand(ev('+', { ctrlKey: true, shiftKey: true }, 'Equal'), bindings)).toBe('view.zoomIn')
    expect(matchCommand(ev('|', { ctrlKey: true }, 'Backslash'), bindings)).toBe('view.toggleSplit')
  })

  it('applies overrides, including unbinding', () => {
    expect(shortcutsFor('file.save', { 'file.save': 'Mod+Alt+S' })).toEqual(['Mod+Alt+S'])
    expect(shortcutsFor('file.save', { 'file.save': '' })).toEqual([])
    const bindings = buildBindings({ 'file.save': 'Mod+Alt+S' })
    expect(matchCommand(ev('s', { ctrlKey: true, altKey: true }), bindings)).toBe('file.save')
    expect(matchCommand(ev('s', { ctrlKey: true }), bindings)).toBeNull()
  })

  it('reports conflicts', () => {
    expect(conflictsFor('Mod+S', 'file.new')).toEqual(['file.save'])
    expect(conflictsFor('Mod+Alt+Q', 'file.new')).toEqual([])
  })

  it('records and formats accelerators', () => {
    expect(acceleratorFromEvent(ev('k', { ctrlKey: true, shiftKey: true }))).toBe('Mod+Shift+K')
    expect(acceleratorFromEvent(ev('Control', { ctrlKey: true }))).toBeNull()
    expect(canonicalAccelerator('ctrl+shift+k')).toBe('Mod+Shift+K')
    expect(formatAccelerator('Mod+Shift+K')).toBe('Ctrl+Shift+K')
    expect(formatAccelerator('Mod+Shift+K', true)).toBe('⌘⇧K')
  })

  it('fuzzy matches subsequences', () => {
    expect(fuzzyScore('sav', 'Save as')).not.toBeNull()
    expect(fuzzyScore('xyz', 'Save as')).toBeNull()
    expect(fuzzyScore('sa', 'Save')!).toBeGreaterThan(fuzzyScore('sa', 'Close a tab')!)
  })
})
