import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

const BAND = {
  plugin: 'progress-desk',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isWorking: false, maxRows: 10, bodyColumns: 100 } as never,
} as const

const LIST = 'mcp__ccd_turn__update_plan'
const items = [
  { content: 'Read the code', status: 'in_progress' },
  { content: 'Write the fix', status: 'pending' },
  { content: 'Run the tests', status: 'pending' },
  { content: 'Ship it', status: 'pending' },
]

// What the shell tool answers in a test of background commands; null: the usual empty answer.
const bash: { answer: (e: Record<string, unknown>) => unknown } = { answer: () => null }

// The tools the mod registered, with their descriptions.
const registered: { name?: string; description?: string }[] = []

// `opened` collects the ids of the panes the mod opens.
async function session($: Engine, on: On, env: Record<string, string> = {}, opened: string[] = []) {
  const clock = mock.clock(on, { now: Date.parse('2026-11-09T12:00:00Z') })
  mock.env(on, { LANG: 'en_US.UTF-8', ...env })
  on('settings.read', async () => ({ value: {} }) as never)
  on('command.register', async () => ({ value: { command: 'desk' } }) as never)
  on('tool.register', async (_, e) => {
    registered.push(e as never)

    return { value: { tool: 'mcp__progress-desk__plan' } } as never
  })
  on('session.start', async () => ({ cwd: '/repo' }) as never)
  let id = 0
  bash.answer = () => null
  on('tool.call', async (_, e) => {
    // A test may answer a shell call itself (see the background commands below).
    const answered = bash.answer(e as never)
    if (answered) return answered as never

    return ((e.tool as string) === 'TaskCreate' ? { result: { task: { id: String(++id) } } } : { result: {} }) as never
  })
  on('agent.spawn', async () => ({ agentId: 'a1', model: 'claude-opus-5-5' }) as never)
  on('prompt.submit', async (_, e) => ({ text: e.text, ...(e.context ? { context: e.context } : {}) }) as never)
  on('turn.start', async (_, e) => ({ turnId: e.turnId }) as never)
  on('ui.open', async (_, e) => {
    opened.push(e.id)

    return { value: { isPlaced: true } } as never
  })
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>engine</Text>
  })
  await $.session.start({ source: 'startup', cwd: '/repo', surface: 'terminal', isInteractive: true } as never)

  return clock
}

// The terminal draws the row as text, so the title and the count can be read.
async function bar($: Engine) {
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const texts = (await ui.findAll({ type: 'Text' })).map(one => one.text ?? '')
  await ui.unmount()

  return texts.join(' | ')
}

test('no list, no bar', async ($, on) => {
  await session($, on)
  expect(await bar($)).not.toContain('Tasks')
})

test('the desktop draws the bar as one drawing', async ($, on) => {
  await session($, on)
  await $.tool.call({ tool: LIST, items } as never)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.findAll({ type: 'Svg' })).length).toBe(1)
  await ui.unmount()
})

test('inside Le Fluff the bar is handed over as a drawing, and the terminal draws none of its own', async ($, on) => {
  const written: { path: string; text: string }[] = []
  on('fs.write', async (_, e) => {
    // The chat's own progress.json is not the band.
    if (!e.path.replace(/\\/g, '/').endsWith('/progress.json')) written.push({ path: e.path, text: e.text })

    return { value: undefined } as never
  })
  // Le Fluff names the folder it reads the drawings from.
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' })
  type Row = { svg: string; width: number; height: number; alt: string; tail: string }
  const band = () => JSON.parse(written.at(-1)!.text) as { order: number; rows: Row[] }

  // No list yet: the band is handed over empty.
  expect(written.at(-1)!.path.replace(/\\/g, '/')).toBe('C:/bands/chat-1/progress-desk.json')
  expect(band()).toEqual({ order: 20, rows: [] })

  await $.tool.call({ tool: LIST, items } as never)
  // The terminal draws only what is beneath this mod.
  expect(await bar($)).toBe('engine')
  await clock.advance(1000)
  const row = band().rows[0]!
  expect(band().rows.length).toBe(1)
  expect(row.alt).toBe('Read the code: Tasks 0/4, 0%')
  expect(row.svg).toContain('>Tasks 0/4<')
  expect(row.tail).toMatch(/^×\d+$/)
  // 100 columns of Le Fluff's terminal, less the room for the count of agents.
  expect(row.width).toBe(772)
  expect(row.height).toBe(22)
  // Le Fluff is always dark, so the drawing does not ask the system.
  expect(row.svg).not.toContain('prefers-color-scheme: dark')

  // A drawing that did not change is not written again; a step that finishes changes it.
  const count = written.length
  await clock.advance(3000)
  expect(written.length).toBe(count)
  await $.tool.call({ tool: LIST, advance: true } as never)
  await clock.advance(1000)
  expect(band().rows[0]!.alt).toBe('Write the fix: Tasks 1/4, 25%')

  // Inside Le Fluff a finished list stays, until its ✕ is pressed there.
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'done' } as never)
  await clock.advance(1000)
  expect(band().rows[0]!.alt).toContain('Done')
  await clock.advance(21_000)
  expect(band().rows[0]!.alt).toContain('Done')
})

test('inside Le Fluff the bar is as wide as the band Le Fluff measured, less its buttons', async ($, on) => {
  const written: { path: string; text: string }[] = []
  on('fs.write', async (_, e) => {
    if (e.path.replace(/\\/g, '/').endsWith('/progress-desk.json')) written.push({ path: e.path, text: e.text })

    return { value: undefined } as never
  })
  // What Le Fluff wrote into band-width.json, or null when it wrote nothing.
  let measured: string | null = null
  on('fs.read', async (_, e) => {
    if (!e.path.replace(/\\/g, '/').endsWith('/band-width.json') || measured === null) throw new Error('ENOENT')

    return { value: measured } as never
  })
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' })
  const width = () => (JSON.parse(written.at(-1)!.text) as { rows: { width: number; svg: string }[] }).rows[0]!

  await $.tool.call({ tool: LIST, items } as never)
  await clock.advance(1000)
  // Not measured yet: as wide as the terminal's 100 columns.
  expect(width().width).toBe(772)
  // The Agents panel stands beside the terminal, and the band runs under both.
  measured = JSON.stringify({ width: 1480 })
  await clock.advance(1000)
  expect(width().width).toBe(1384)
  expect(width().svg).toContain('width="1384"')
  // A narrow band still leaves the title its room, and a band never makes a row wider than Le Fluff shows.
  measured = JSON.stringify({ width: 120 })
  await clock.advance(1000)
  expect(width().width).toBe(180)
  measured = JSON.stringify({ width: 9000 })
  await clock.advance(1000)
  expect(width().width).toBe(4000)
  // A file that is not a width counts as none.
  measured = '{"width": "wide"}'
  await clock.advance(1000)
  expect(width().width).toBe(772)
  measured = '{"wid'
  await clock.advance(1000)
  expect(width().width).toBe(772)
})

type SideRow = { svg?: string; width?: number; height?: number; alt?: string; text?: string; button?: { id: string; label: string }; press?: string }
type Handed = {
  order: number
  rows: { alt: string; buttons: { id: string; label: string }[] }[]
  panel?: { title: string; shown: number; rows: SideRow[]; buttons: { id: string; label: string }[]; close: string }
}

// Le Fluff notes each click on one of the mod's buttons in a file the mod reads. `press` adds one.
function clicks(on: On) {
  const presses: { n: number; id: string }[] = []
  on('fs.read', async (_, e) => {
    if (!e.path.replace(/\\/g, '/').endsWith('/presses/progress-desk.json')) throw new Error('ENOENT')

    return { value: JSON.stringify({ presses }) } as never
  })

  return (id: string) => presses.push({ n: presses.length + 1, id })
}

// The person types /desk, or /desk open.
const desk = ($: Engine, args = '') => $.command.run({ command: 'desk', args } as never)

// Collects what the mod writes into the folder Le Fluff names.
function folder(on: On) {
  const written: string[] = []
  const progress: string[] = []
  on('fs.write', async (_, e) => {
    // The chat's own progress.json (see the progress tests) is kept apart from the band.
    ;(e.path.replace(/\\/g, '/').endsWith('/progress.json') ? progress : written).push(e.text)

    return { value: undefined } as never
  })
  const handed = () => JSON.parse(written.at(-1)!) as Handed
  handed.progress = () => JSON.parse(progress.at(-1)!) as Progress
  handed.progressWrites = () => progress.length

  return handed
}

type Progress = {
  steps: { done: number; total: number; at: number; now: string } | null
  activity: string
  contextPct: number
  tokens: number
  costUsd: number
  started: number
  updated: number
}

test('inside Le Fluff /desk hands the Agents panel over as drawings, and opens no pane', async ($, on) => {
  const handed = folder(on)
  const opened: string[] = []
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' }, opened)
  // Closed at the start: no panel.
  expect(handed().panel).toBeUndefined()

  expect((await desk($)).text).toBe('Agents panel opened.')
  // The terminal would draw a pane as text, so none is opened.
  expect(opened).toEqual([])
  const first = handed().panel!
  expect(first.title).toBe('Agents')
  expect(first.shown).toBeGreaterThan(0)
  // The header with Cost, Tokens and Time is a drawing; the rest is in words while no subagent ran.
  expect(first.rows.length).toBe(2)
  expect(first.rows[0]!.width).toBe(440)
  expect(first.rows[0]!.height).toBe(44)
  expect(first.rows[0]!.svg).toContain('>Cost<')
  expect(first.rows[0]!.svg).not.toContain('prefers-color-scheme: dark')
  expect(first.rows[1]).toEqual({ text: 'No subagents yet.' })
  // The band keeps its own rows beside the panel.
  expect(handed().order).toBe(20)

  // A subagent that starts shows as a drawing under its section head. The panel is shown already,
  // so it keeps its number.
  await $.agent.spawn({ description: 'Fix it', subagentType: 'general-purpose', prompt: 'go', tool_use_id: 't1' } as never)
  await $.tool.call({ tool: 'Read', file_path: 'C:\\repo\\src\\main.ts', agentId: 'a1' } as never)
  await clock.advance(1000)
  let side = handed().panel!
  expect(side.shown).toBe(first.shown)
  expect(side.rows.map(row => row.text ?? row.alt)).toEqual(['≈$0.00, 0 tokens, 0:01', 'Running · 1', 'Fix it: Opus 5.5, running'])
  expect(side.rows[2]!.width).toBe(440)
  expect(side.rows[2]!.height).toBe(66)
  // At this width there is room for what the subagent is doing beside its numbers.
  expect(side.rows[2]!.svg).toContain('Reading main.ts')
  expect(side.rows[2]!.svg).toContain('0:01')
  // Its clock ticks once a second, and the drawing follows.
  await clock.advance(1000)
  side = handed().panel!
  expect(side.rows[2]!.svg).toContain('0:02')

  // A second /desk closes it, and /desk open opens it anew with a new number.
  expect((await desk($)).text).toBe('Agents panel closed.')
  expect(handed().panel).toBeUndefined()
  expect((await desk($, 'open')).text).toBe('Agents panel opened.')
  const again = handed().panel!.shown
  expect(again).toBeGreaterThan(first.shown)
  // /desk open on a panel that is shown opens it anew too, so Le Fluff shows one that was hidden there.
  await desk($, 'open')
  expect(handed().panel!.shown).toBeGreaterThan(again)
  expect(opened).toEqual([])
})

test('inside Le Fluff the panel opens by itself when a subagent starts, once', async ($, on) => {
  const handed = folder(on)
  const opened: string[] = []
  await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' }, opened)
  await $.tool.call({ tool: LIST, items } as never)
  await $.agent.spawn({ description: 'Fix it', subagentType: 'general-purpose', prompt: 'go', tool_use_id: 't1' } as never)
  const side = handed().panel!
  expect(side.rows.map(row => row.text ?? row.alt)).toEqual(['Read the code: ≈$0.00, 0 tokens, 0:00', 'Running · 1', 'Fix it: Opus 5.5, running'])
  // With a to-do list the header names it, and is taller.
  expect(side.rows[0]!.height).toBe(72)
  expect(opened).toEqual([])

  // Closed by hand, it stays closed when the next subagent starts.
  await desk($)
  await $.agent.spawn({ description: 'Test it', subagentType: 'general-purpose', prompt: 'go', tool_use_id: 't2' } as never)
  expect(handed().panel).toBeUndefined()
})

test("inside Le Fluff the desktop's buttons work: the count, ✕, Collapse and the Finished head", async ($, on) => {
  const handed = folder(on)
  const press = clicks(on)
  // A subagent's turn ends, so it counts as finished.
  on('turn.complete', async () => ({ text: 'Fixed.' }) as never)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' })
  await $.tool.call({ tool: LIST, items } as never)
  await clock.advance(1000)
  // The row hands over the count of agents and ✕ as buttons.
  expect(handed().rows[0]!.buttons).toEqual([
    { id: 'agents', label: '×0' },
    { id: 'dismiss', label: '✕' },
  ])
  expect(handed().panel).toBeUndefined()

  // The count opens the panel, with Collapse in its title line, and its ✕ closes it in the mod.
  press('agents')
  await clock.advance(500)
  let side = handed().panel!
  expect(side.buttons).toEqual([{ id: 'compact', label: 'Collapse' }])
  expect(side.close).toBe('close-agents')

  // A finished subagent's head is a button that folds the finished agents away and back.
  await $.agent.spawn({ description: 'Fix it', subagentType: 'general-purpose', prompt: 'go', tool_use_id: 't1' } as never)
  await $.turn.complete({ agentId: 'a1', reason: 'answer', answer: 'Fixed.' } as never)
  await clock.advance(1000)
  side = handed().panel!
  const head = side.rows.find(row => row.button)!
  expect(head.button).toEqual({ id: 'done', label: '▾ Finished · 1' })
  const count = side.rows.length
  press('done')
  await clock.advance(500)
  expect(handed().panel!.rows.find(row => row.button)!.button!.label).toBe('▸ Finished · 1')
  expect(handed().panel!.rows.length).toBe(count - 1)
  press('done')
  await clock.advance(500)
  expect(handed().panel!.rows.length).toBe(count)

  // Collapse leaves one small drawing, and Expand brings the whole panel back.
  press('compact')
  await clock.advance(500)
  side = handed().panel!
  expect(side.buttons).toEqual([{ id: 'compact', label: 'Expand' }])
  expect(side.rows.length).toBe(1)
  expect(side.rows[0]!.height).toBe(32)
  press('compact')
  await clock.advance(500)
  expect(handed().panel!.rows.length).toBeGreaterThan(1)

  // The count again closes it. The panel's ✕ only closes: pressed on a closed panel, it opens nothing.
  press('agents')
  press('close-agents')
  await clock.advance(500)
  expect(handed().panel).toBeUndefined()
  press('agents')
  await clock.advance(500)
  expect(handed().panel).toBeDefined()
  press('close-agents')
  await clock.advance(500)
  expect(handed().panel).toBeUndefined()

  // ✕ takes the bar away. Each click is answered once.
  press('dismiss')
  await clock.advance(500)
  expect(handed().rows).toEqual([])
  await clock.advance(3000)
  expect(handed().rows).toEqual([])
  expect(handed().panel).toBeUndefined()
})

test('in a Le Fluff that does not draw buttons yet, a finished bar still goes away by itself', async ($, on) => {
  const handed = folder(on)
  const press = clicks(on)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1' })
  await $.tool.call({ tool: LIST, items } as never)
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'done' } as never)
  await clock.advance(1000)
  expect(handed().rows[0]!.alt).toContain('Done')
  // Such a Le Fluff notes no clicks, so none is looked for.
  press('agents')
  await clock.advance(21_000)
  expect(handed().rows).toEqual([])
  expect(handed().panel).toBeUndefined()
})

test('clicks from before a start are not answered again', async ($, on) => {
  const handed = folder(on)
  const press = clicks(on)
  press('agents')
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' })
  await clock.advance(1000)
  expect(handed().panel).toBeUndefined()
  press('agents')
  await clock.advance(500)
  expect(handed().panel).toBeDefined()
})

// Le Fluff writes the helper chats this chat opened into helpers.json, and notes the clicks in presses.
// `set` gives the list Le Fluff writes; null takes the file away.
function leFluffFiles(on: On) {
  let helpers: unknown[] | null = null
  const presses: { n: number; id: string }[] = []
  on('fs.read', async (_, e) => {
    const where = e.path.replace(/\\/g, '/')
    if (where.endsWith('/presses/progress-desk.json')) return { value: JSON.stringify({ presses }) } as never
    if (where === 'C:/bands/chat-1/helpers.json' && helpers) return { value: JSON.stringify({ helpers }) } as never
    throw new Error('ENOENT')
  })

  return {
    set: (list: unknown[] | null) => {
      helpers = list
    },
    press: (id: string) => presses.push({ n: presses.length + 1, id }),
  }
}

const helper = (more: Record<string, unknown> = {}) => ({
  id: '2b1c9d7e-0000-4000-8000-000000000001',
  name: 'Le Fluff: step 5 - sub 1',
  ai: 'claude',
  model: 'claude-sonnet-5-5',
  label: 'Sonnet 5.5',
  effort: 'high',
  state: 'working',
  task: 'Read AGENTS.md and fix the panel.',
  started: Date.parse('2026-11-09T11:59:00Z'),
  ...more,
})

test('inside Le Fluff the panel shows a card for each helper chat, whose click is for Le Fluff', async ($, on) => {
  const handed = folder(on)
  const files = leFluffFiles(on)
  const opened: string[] = []
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' }, opened)
  await $.tool.call({ tool: LIST, items } as never)
  await clock.advance(1000)
  // No helper chat: no panel, and the count of agents counts the subagents only.
  expect(handed().panel).toBeUndefined()
  expect(handed().rows[0]!.buttons[0]).toEqual({ id: 'agents', label: '×0' })

  // The first helper chat opens the panel by itself, as the first subagent does. Its card stands
  // under its own head, under the header, and a click on it is Le Fluff's own.
  files.set([helper()])
  await clock.advance(1000)
  let side = handed().panel!
  expect(side.rows.map(row => row.text ?? row.alt)).toEqual([
    'Read the code: ≈$0.00, 0 tokens, 0:00',
    'Helper chats · 1',
    'Le Fluff: step 5 - sub 1: Sonnet 5.5 · high, Working',
    'No subagents yet.',
  ])
  const card = side.rows[2]!
  expect(card.press).toBe('lefluff-chat:2b1c9d7e-0000-4000-8000-000000000001')
  expect(card.width).toBe(440)
  expect(card.height).toBe(58)
  expect(card.svg).toContain('>Le Fluff: step 5 - sub 1<')
  expect(card.svg).toContain('Read AGENTS.md and fix the panel.')
  expect(card.svg).toContain('class="live"')
  expect(card.svg).toContain('class="c-other run"')
  expect(card.svg).not.toContain('prefers-color-scheme: dark')
  expect(handed().rows[0]!.buttons[0]).toEqual({ id: 'agents', label: '×0' })
  expect(opened).toEqual([])

  // Its AI waits: the crab stands still. A ChatGPT helper that stopped is a dim round mark.
  const sub2 = { id: 'chat-2', name: 'Le Fluff: step 5 - sub 2', ai: 'chatgpt', model: 'gpt-6-astra', label: 'GPT-6 Astra', effort: null }
  files.set([helper({ state: 'waiting' }), helper({ ...sub2, state: 'stopped', task: '' })])
  await clock.advance(1000)
  side = handed().panel!
  expect(side.rows.slice(1, 4).map(row => row.text ?? row.alt)).toEqual([
    'Helper chats · 2',
    'Le Fluff: step 5 - sub 1: Sonnet 5.5 · high, Waits',
    'Le Fluff: step 5 - sub 2: GPT-6 Astra, Stopped',
  ])
  expect(side.rows[2]!.svg).not.toContain('class="live"')
  expect(side.rows[2]!.svg).not.toContain(' run"')
  expect(side.rows[3]!.svg).toContain('fill="#10A37F" opacity="0.45"')
  expect(side.rows[3]!.press).toBe('lefluff-chat:chat-2')

  // The mod does not answer a click on a card itself: the panel stays as it is.
  files.press('lefluff-chat:chat-2')
  await clock.advance(500)
  expect(handed().panel!.rows.length).toBe(side.rows.length)

  // A helper that closed is gone, and with the last one the head goes too.
  files.set([helper({ state: 'waiting' })])
  await clock.advance(1000)
  expect(handed().panel!.rows.filter(row => row.press).length).toBe(1)
  files.set(null)
  await clock.advance(1000)
  expect(handed().panel!.rows.map(row => row.text ?? row.alt)).toEqual(['Read the code: ≈$0.00, 0 tokens, 0:00', 'No subagents yet.'])

  // Closed by hand, it stays closed when a helper chat comes again.
  await desk($)
  files.set([helper()])
  await clock.advance(1000)
  expect(handed().panel).toBeUndefined()
})

test('with the panel set to never, a helper chat opens no panel; with /desk its card shows', { options: { autoOpen: 'never' } }, async ($, on) => {
  const handed = folder(on)
  const files = leFluffFiles(on)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' })
  files.set([helper()])
  await clock.advance(1000)
  expect(handed().panel).toBeUndefined()
  await desk($)
  expect(handed().panel!.rows[1]).toEqual({ text: 'Helper chats · 1' })
})

test('in a Le Fluff that does not draw buttons, a helper card is only a drawing; broken entries are left out', async ($, on) => {
  const handed = folder(on)
  const files = leFluffFiles(on)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1' })
  files.set([helper({ id: '../x' }), helper({ name: '  ' }), 'text', helper()])
  await clock.advance(1000)
  const side = handed().panel!
  expect(side.rows.map(row => row.text ?? row.alt)).toEqual([
    '≈$0.00, 0 tokens, 0:00',
    'Helper chats · 1',
    'Le Fluff: step 5 - sub 1: Sonnet 5.5 · high, Working',
    'No subagents yet.',
  ])
  expect(side.rows[2]!.press).toBeUndefined()
})

test('outside Le Fluff no helper file is read, and the pane draws as before', async ($, on) => {
  const read: string[] = []
  on('fs.read', async (_, e) => {
    read.push(e.path)
    throw new Error('ENOENT')
  })
  on('ui.panes', async () => ({ value: [] }) as never)
  const clock = await session($, on)
  await clock.advance(3000)
  await desk($)
  expect(read).toEqual([])
})

test('a helper that calls the plan tool gets an answer instead of an error, and the bar stays as it is', async ($, on) => {
  await session($, on)
  await $.tool.call({ tool: LIST, items } as never)
  await $.agent.spawn({ description: 'Fix it', subagentType: 'general-purpose', prompt: 'go', tool_use_id: 't1' } as never)
  const said = (await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: [{ text: 'Mine', status: 'in_progress' }], agentId: 'a1' } as never)) as {
    result?: unknown
  }
  expect(String(said.result)).toBe('Only the main chat keeps a plan. Carry on with your task.')
  expect(await bar($)).toContain('Tasks 0/4')
})

test('outside Le Fluff /desk and a subagent open the pane as before, and nothing is handed over', async ($, on) => {
  let writes = 0
  on('fs.write', async () => {
    writes++

    return { value: undefined } as never
  })
  on('ui.panes', async () => ({ value: [] }) as never)
  const opened: string[] = []
  await session($, on, {}, opened)
  expect((await desk($)).text).toBe('Agents panel opened.')
  await $.agent.spawn({ description: 'Fix it', subagentType: 'general-purpose', prompt: 'go', tool_use_id: 't1' } as never)
  expect(opened).toEqual(['desk-agents', 'desk-agents'])
  expect(writes).toBe(0)
})

test("the desktop app's task list drives the bar", async ($, on) => {
  await session($, on)

  await $.tool.call({ tool: LIST, items } as never)
  let shown = await bar($)
  expect(shown).toContain('Tasks 0/4')
  expect(shown).toContain('Read the code')

  await $.tool.call({ tool: LIST, advance: true } as never)
  shown = await bar($)
  expect(shown).toContain('Tasks 1/4')
  expect(shown).toContain('Write the fix')

  await $.tool.call({ tool: LIST, done: [2], start: 4 } as never)
  shown = await bar($)
  expect(shown).toContain('Tasks 2/4')
  expect(shown).toContain('Ship it')

  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'done' } as never)
  expect(await bar($)).toContain('Done')
})

test('a finished bar hides by itself, and a new list brings it back', async ($, on) => {
  const clock = await session($, on)
  await $.tool.call({ tool: LIST, items } as never)
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'done' } as never)
  await clock.advance(21_000)
  expect(await bar($)).not.toContain('Done')

  await $.tool.call({ tool: LIST, items } as never)
  expect(await bar($)).toContain('Tasks 0/4')
})

test("the mod's own plan tool drives the bar", async ($, on) => {
  await session($, on)
  const said = (await $.tool.call({
    tool: 'mcp__progress-desk__plan',
    steps: [
      { text: 'One', status: 'completed' },
      { text: 'Two', status: 'in_progress' },
    ],
  } as never)) as { result?: unknown }
  expect(String(said.result)).toBe('Drawn: 1 of 2 steps done.')
  const shown = await bar($)
  expect(shown).toContain('Tasks 1/2')
  expect(shown).toContain('Two')
})

test('with no list seen, one reminder comes on the second tool call', async ($, on) => {
  await session($, on)
  const call = async () => ((await $.tool.call({ tool: 'Bash', command: 'ls' } as never)) as { context?: string[] }).context ?? []
  expect(await call()).toEqual([])
  expect((await call()).join(' ')).toContain('mcp__progress-desk__plan')
  expect(await call()).toEqual([])
})

test('no reminder once a list has been seen', async ($, on) => {
  await session($, on)
  await $.tool.call({ tool: LIST, items } as never)
  for (let i = 0; i < 3; i++) {
    expect(((await $.tool.call({ tool: 'Bash', command: 'ls' } as never)) as { context?: string[] }).context ?? []).toEqual([])
  }
})

test('TodoWrite drives the bar', async ($, on) => {
  await session($, on)
  await $.tool.call({
    tool: 'TodoWrite',
    todos: [
      { content: 'One', status: 'completed', activeForm: 'x' },
      { content: 'Two', status: 'in_progress', activeForm: 'x' },
    ],
  } as never)
  const shown = await bar($)
  expect(shown).toContain('Tasks 1/2')
  expect(shown).toContain('Two')
})

test('TaskCreate and TaskUpdate drive the bar', async ($, on) => {
  await session($, on)
  await $.tool.call({ tool: 'TaskCreate', subject: 'First', description: 'x' } as never)
  await $.tool.call({ tool: 'TaskCreate', subject: 'Second', description: 'x' } as never)
  await $.tool.call({ tool: 'TaskUpdate', taskId: '1', status: 'completed' } as never)
  await $.tool.call({ tool: 'TaskUpdate', taskId: '2', status: 'in_progress' } as never)
  const shown = await bar($)
  expect(shown).toContain('Tasks 1/2')
  expect(shown).toContain('Second')
})

// A message as it reaches the chat: submitted, then its turn starts. `origin` says who sent it.
let turns = 0
async function message($: Engine, text: string, origin: Record<string, unknown> = { kind: 'composer' }, extra: Record<string, unknown> = {}) {
  await $.prompt.submit({ text, origin, wait: false, ...extra } as never)
  await $.turn.start({ text, turnId: `t${++turns}` } as never)
}

const finished = [
  { text: 'Find the cause', status: 'completed' },
  { text: 'Tell the user', status: 'completed' },
]
const open = [
  { text: 'Find the cause', status: 'completed' },
  { text: 'Tell the user', status: 'in_progress' },
]

test('a new message from the person takes the old list off the bar, finished or not, and the next list brings the bar back', async ($, on) => {
  await session($, on)
  const plan = (steps: unknown[]) => $.tool.call({ tool: 'mcp__progress-desk__plan', steps } as never)

  await plan(finished)
  expect(await bar($)).toContain('Done')
  await message($, 'make the tabs blue')
  // The old list is gone; the bar shows the message at once, until the chat's list comes.
  let first = await bar($)
  expect(first).toContain('make the tabs blue')
  expect(first).toContain('Working')
  expect(first).not.toContain('Tell the user')

  await plan(open)
  expect(await bar($)).toContain('Tell the user')
  // Also from the phone, through Remote Control.
  await message($, 'and the buttons too', { kind: 'bridge' })
  first = await bar($)
  expect(first).toContain('and the buttons too')
  expect(first).not.toContain('Tell the user')

  await plan([{ text: 'Make the tabs blue', status: 'in_progress' }, { text: 'Tell the user', status: 'pending' }])
  const shown = await bar($)
  expect(shown).toContain('Make the tabs blue')
  expect(shown).toContain('Tasks 0/2')
})

test('a finished background job, a message from another session, a slash command and a subagent keep the list', async ($, on) => {
  await session($, on)
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: open } as never)

  await message($, '<task-notification>the app test ended</task-notification>', { kind: 'task-notification' })
  expect(await bar($)).toContain('Tell the user')
  await message($, 'a note from another chat', { kind: 'peer' })
  expect(await bar($)).toContain('Tell the user')
  // A slash command that starts no turn, and a compact, which goes on with the same work.
  await $.prompt.submit({ text: '/desk', origin: { kind: 'composer' }, wait: false, command: { name: 'desk', args: '' } } as never)
  expect(await bar($)).toContain('Tell the user')
  await message($, '/compact', { kind: 'composer' }, { command: { name: 'compact', args: '' } })
  expect(await bar($)).toContain('Tell the user')
  // A prompt the person does not see as typed.
  await message($, 'hidden', { kind: 'composer' }, { isMeta: true })
  expect(await bar($)).toContain('Tell the user')
  // A subagent's turn, and a continuation, which starts with no message.
  await $.prompt.submit({ text: 'go on', origin: { kind: 'composer' }, wait: false } as never)
  await $.turn.start({ text: 'look', turnId: 'sub', agentId: 'a1' } as never)
  await $.turn.start({ text: '', turnId: 'more' } as never)
  expect(await bar($)).toContain('Tell the user')
  // The message's own turn then takes the list off.
  await $.turn.start({ text: 'go on', turnId: 'main' } as never)
  const taken = await bar($)
  expect(taken).toContain('go on')
  expect(taken).not.toContain('Tell the user')
})

test('a message typed while the chat works keeps the list while the running turn takes it in, and takes it off when it starts a turn of its own', async ($, on) => {
  await session($, on)
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: open } as never)
  await $.prompt.submit({ text: 'also check the menu', origin: { kind: 'composer' }, wait: false, turnId: 'running' } as never)
  expect(await bar($)).toContain('Tell the user')
  await $.turn.start({ text: 'also check the menu', turnId: 'next' } as never)
  const taken = await bar($)
  expect(taken).toContain('also check the menu')
  expect(taken).not.toContain('Tell the user')
})

test('after a new message TaskCreate starts a new list, and a change to the old list brings it back', async ($, on) => {
  await session($, on)
  await $.tool.call({ tool: 'TaskCreate', subject: 'Old one', description: 'x' } as never)
  await $.tool.call({ tool: 'TaskCreate', subject: 'Old two', description: 'x' } as never)
  await $.tool.call({ tool: 'TaskUpdate', taskId: '1', status: 'in_progress' } as never)
  await message($, 'something new')
  const row = await bar($)
  expect(row).toContain('something new')
  expect(row).not.toContain('Old one')
  await $.tool.call({ tool: 'TaskCreate', subject: 'New one', description: 'x' } as never)
  let shown = await bar($)
  expect(shown).toContain('Tasks 0/1')
  expect(shown).toContain('New one')

  // The chat carries the old list on instead: it comes back.
  await message($, 'no, finish the old one')
  await $.tool.call({ tool: LIST, items } as never)
  await message($, 'go on')
  await $.tool.call({ tool: LIST, advance: true } as never)
  shown = await bar($)
  expect(shown).toContain('Tasks 1/4')
  expect(shown).toContain('Write the fix')
  // Wrapping up a list that is off the bar does not bring it back.
  await message($, 'thanks')
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'done' } as never)
  const after = await bar($)
  expect(after).toContain('thanks')
  expect(after).not.toContain('Done')
})

test("inside Le Fluff a finished list stays until a new message, which hands over the message's row at once", async ($, on) => {
  const written: { path: string; text: string }[] = []
  on('fs.write', async (_, e) => {
    if (e.path.replace(/\\/g, '/').endsWith('/progress-desk.json')) written.push({ path: e.path, text: e.text })

    return { value: undefined } as never
  })
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' })
  const band = () => JSON.parse(written.at(-1)!.text) as { rows: { alt: string }[] }
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: finished } as never)
  await clock.advance(21_000)
  expect(band().rows[0]!.alt).toContain('Done')
  // No look of the clock in between: the band is written at the message.
  await message($, 'next thing')
  expect(band().rows.map(row => row.alt)).toEqual(['next thing: Working, 0%'])
})

test('/clear starts with an empty bar, and the list of the conversation before is gone; an exit leaves it', async ($, on) => {
  on('session.end', async (_, e) => ({ sessionId: e.sessionId }) as never)
  await session($, on)
  await $.tool.call({ tool: LIST, items } as never)
  expect(await bar($)).toContain('Tasks 0/4')
  await $.session.end({ reason: 'prompt_input_exit', sessionId: 's0', resume: { id: 's0' } } as never)
  expect(await bar($)).toContain('Tasks 0/4')
  await $.session.end({ reason: 'clear', sessionId: 's1', resume: { id: 's1' } } as never)
  expect(await bar($)).toBe('engine')
  await $.tool.call({ tool: LIST, advance: true } as never)
  expect(await bar($)).toBe('engine')
})

test("the plan tool's description asks for the list first", async ($, on) => {
  await session($, on)
  const said = registered.filter(one => one.name === 'plan').at(-1)?.description ?? ''
  expect(said).toContain('A new message from the user clears the bar')
  expect(said).toContain('call this first, before your other tool calls')
})

test('every step ticked while the chat still works says Finishing, and Done comes when its turn is over', async ($, on) => {
  on('turn.complete', async () => ({ text: 'ok' }) as never)
  const clock = await session($, on)
  await message($, 'fix the tabs')
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: finished } as never)
  let shown = await bar($)
  expect(shown).toContain('Finishing')
  expect(shown).toContain('Tell the user')
  expect(shown).not.toContain('Done')
  // The chat still works: a commit after the last tick. No hold runs out while it works.
  await $.tool.call({ tool: 'Bash', command: 'git commit' } as never)
  await clock.advance(25_000)
  expect(await bar($)).toContain('Finishing')
  // A subagent's turn that ends is not the chat's.
  await $.turn.complete({ agentId: 'a9', reason: 'answer', answer: 'x' } as never)
  expect(await bar($)).toContain('Finishing')

  await $.turn.complete({ reason: 'answer', answer: 'ok' } as never)
  shown = await bar($)
  expect(shown).toContain('Done')
  expect(shown).not.toContain('Finishing')
  // Outside Le Fluff the finished bar goes 20 seconds after the answer.
  await clock.advance(21_000)
  expect(await bar($)).toBe('engine')
})

test('a list that is Done says Finishing again while the chat looks at a finished background job', async ($, on) => {
  on('turn.complete', async () => ({ text: 'ok' }) as never)
  await session($, on)
  await message($, 'run the tests')
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: finished } as never)
  await $.turn.complete({ reason: 'answer', answer: 'ok' } as never)
  expect(await bar($)).toContain('Done')

  await message($, '<task-notification>the app test ended</task-notification>', { kind: 'task-notification' })
  expect(await bar($)).toContain('Finishing')
  await $.turn.complete({ reason: 'answer', answer: 'ok' } as never)
  expect(await bar($)).toContain('Done')
  // A list with a step still open is never Finishing or Done at the end of a turn: it waits for the person.
  await message($, 'next')
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: open } as never)
  await $.turn.complete({ reason: 'answer', answer: 'ok' } as never)
  const text = await bar($)
  expect(text).toContain('Waiting for you · 1/2')
  expect(text).not.toContain('Finishing')
  expect(text).not.toContain('Done')
})

test('inside Le Fluff the band says Finishing while the chat works, then Done, which stays until ✕', async ($, on) => {
  const written: { path: string; text: string }[] = []
  on('fs.write', async (_, e) => {
    if (e.path.replace(/\\/g, '/').endsWith('/progress-desk.json')) written.push({ path: e.path, text: e.text })

    return { value: undefined } as never
  })
  on('turn.complete', async () => ({ text: 'ok' }) as never)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' })
  const band = () => JSON.parse(written.at(-1)!.text) as { rows: { alt: string; svg: string }[] }
  await message($, 'fix the tabs')
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: finished } as never)
  await clock.advance(1000)
  expect(band().rows[0]!.alt).toBe('Tell the user: Finishing, 100%')
  expect(band().rows[0]!.svg).toContain('>Finishing<')
  await $.turn.complete({ reason: 'answer', answer: 'ok' } as never)
  await clock.advance(1000)
  expect(band().rows[0]!.alt).toBe('Tell the user: Done, 100%')
  await clock.advance(30_000)
  expect(band().rows[0]!.alt).toBe('Tell the user: Done, 100%')
})

test('in Russian Finishing has its own word', { options: { language: 'ru' } }, async ($, on) => {
  await session($, on)
  await message($, 'go')
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: finished } as never)
  expect(await bar($)).toContain('Завершение')
})

test('in Hebrew Finishing has its own word', { options: { language: 'he' } }, async ($, on) => {
  await session($, on)
  await message($, 'go')
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: finished } as never)
  expect(await bar($)).toContain('לקראת סיום')
})

test('in the desktop app a message clears the bar too: it comes through the Agent SDK', async ($, on) => {
  await session($, on)
  await $.tool.call({ tool: LIST, items } as never)
  expect(await bar($)).toContain('Tasks 0/4')
  await message($, 'something new', { kind: 'sdk' })
  const row = await bar($)
  expect(row).toContain('something new')
  expect(row).not.toContain('Tasks 0/4')
})

test('in the desktop app the mod offers no list tool of its own, the bar follows the desktop list, and no reminder names the missing tool', async ($, on) => {
  const from = registered.length
  await session($, on, { CLAUDE_CODE_ENTRYPOINT: 'claude-desktop' })
  expect(registered.slice(from).some(one => one.name === 'plan')).toBe(false)
  for (let i = 0; i < 3; i++) {
    expect(((await $.tool.call({ tool: 'Bash', command: 'ls' } as never)) as { context?: string[] }).context ?? []).toEqual([])
  }
  await $.tool.call({ tool: LIST, items } as never)
  expect(await bar($)).toContain('Read the code')
})

test('in the terminal the list tool is offered as before', async ($, on) => {
  const from = registered.length
  await session($, on, { CLAUDE_CODE_ENTRYPOINT: 'cli' })
  expect(registered.slice(from).some(one => one.name === 'plan')).toBe(true)
})

test("once a chat used the desktop's list, the mod's own list is refused, so the bar never flips between two lists", async ($, on) => {
  await session($, on)
  await $.tool.call({ tool: LIST, items } as never)
  const said = (await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: open } as never)) as { result?: unknown }
  expect(String(said.result)).toContain('mcp__ccd_turn__update_plan')
  const shown = await bar($)
  expect(shown).toContain('Tasks 0/4')
  expect(shown).toContain('Read the code')
})

test('a list with other steps and no new step done is drawn, and the chat is asked to keep its steps', async ($, on) => {
  await session($, on)
  const plan = async (steps: unknown[]) => String(((await $.tool.call({ tool: 'mcp__progress-desk__plan', steps } as never)) as { result?: unknown }).result)
  const first = [
    { text: 'Read the code', status: 'in_progress' },
    { text: 'Fix it', status: 'pending' },
    { text: 'Test it', status: 'pending' },
  ]
  expect(await plan(first)).toBe('Drawn: 0 of 3 steps done.')
  // Merged into other steps, none done: the bar jumps.
  const other = [
    { text: 'Read and fix', status: 'in_progress' },
    { text: 'Test it', status: 'pending' },
  ]
  const said = await plan(other)
  expect(said).toContain('Drawn: 0 of 2 steps done.')
  expect(said).toContain('Keep the same steps')
  expect(await bar($)).toContain('Read and fix')
  // A tick is no jump, and the same list again is none.
  expect(await plan([{ text: 'Read and fix', status: 'completed' }, { text: 'Test it', status: 'in_progress' }])).toBe('Drawn: 1 of 2 steps done.')
  expect(await plan([{ text: 'Read and fix', status: 'completed' }, { text: 'Test it', status: 'in_progress' }])).toBe('Drawn: 1 of 2 steps done.')
  // A new list after a finished one, or after a new message, is a new task.
  expect(await plan(finished)).toBe('Drawn: 2 of 2 steps done.')
  expect(await plan(first)).toBe('Drawn: 0 of 3 steps done.')
  await message($, 'something else')
  expect(await plan(other)).toBe('Drawn: 0 of 2 steps done.')
})

test("the desktop's list gets the same ask when a whole new list has other steps and no new step done", async ($, on) => {
  await session($, on)
  const context = async (e: Record<string, unknown>) => (((await $.tool.call({ tool: LIST, ...e } as never)) as { context?: string[] }).context ?? []).join(' ')
  expect(await context({ items })).toBe('')
  expect(await context({ advance: true })).toBe('')
  expect(await context({ items: [{ content: 'Look again', status: 'in_progress' }, { content: 'Ship it', status: 'pending' }] })).toContain('Keep the same steps')
  expect(await bar($)).toContain('Look again')
})

test('a message typed while the chat works brings no reminder while its list is on the bar; a new turn starts the count over', async ($, on) => {
  await session($, on)
  const call = async () => ((await $.tool.call({ tool: 'Bash', command: 'ls' } as never)) as { context?: string[] }).context ?? []
  await message($, 'build it')
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: open } as never)
  await $.prompt.submit({ text: 'also the menu', origin: { kind: 'composer' }, wait: false, turnId: 't-running' } as never)
  for (let i = 0; i < 3; i++) expect(await call()).toEqual([])
  // A turn of its own without a list gets the reminder on its second call.
  await $.turn.start({ text: '', turnId: 't-next' } as never)
  expect(await call()).toEqual([])
  expect((await call()).join(' ')).toContain('mcp__progress-desk__plan')
})

test("the plan tool's description asks for the same steps", async ($, on) => {
  await session($, on)
  const said = registered.filter(one => one.name === 'plan').at(-1)?.description ?? ''
  expect(said).toContain('with the same steps unless the plan really changed')
})

// The percent the terminal's row shows.
const percent = async ($: Engine) => Number(/(\d+)%/.exec(await bar($))?.[1] ?? NaN)
const fourSteps = (done: number) =>
  ['Read', 'Fix', 'Test', 'Tell'].map((text, i) => ({ text, status: i < done ? 'completed' : i === done ? 'in_progress' : 'pending' }))

test('the bar moves on with the time the chat works on a step, slower past its guess, and fills the step only at its tick', async ($, on) => {
  const clock = await session($, on)
  await message($, 'build it')
  const plan = (done: number) => $.tool.call({ tool: 'mcp__progress-desk__plan', steps: fourSteps(done) } as never)
  await plan(0)
  expect(await percent($)).toBe(0)
  // The first step is guessed at 75 seconds: a minute in, most of its part.
  await clock.advance(60_000)
  let p = await percent($)
  expect(p).toBeGreaterThanOrEqual(14)
  expect(p).toBeLessThanOrEqual(17)
  // The tick fills the step; the next one is guessed from it, a minute.
  await plan(1)
  expect(await percent($)).toBe(25)
  await clock.advance(60_000)
  p = await percent($)
  expect(p).toBeGreaterThanOrEqual(40)
  expect(p).toBeLessThanOrEqual(44)
  // Far past its guess it slows down and never fills the step before its tick.
  await clock.advance(30 * 60_000)
  p = await percent($)
  expect(p).toBeGreaterThanOrEqual(45)
  expect(p).toBeLessThan(50)
  await plan(2)
  expect(await percent($)).toBe(50)
})

test('while the chat only waits for the person the bar stands still, and a turn of its own goes on from there', async ($, on) => {
  on('turn.complete', async () => ({ text: 'ok' }) as never)
  const clock = await session($, on)
  await message($, 'build it')
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: fourSteps(0) } as never)
  await clock.advance(30_000)
  const moved = await percent($)
  expect(moved).toBeGreaterThan(0)
  await $.turn.complete({ reason: 'answer', answer: 'ok' } as never)
  await clock.advance(10 * 60_000)
  expect(await percent($)).toBe(moved)
  await message($, '<task-notification>done</task-notification>', { kind: 'task-notification' })
  await clock.advance(30_000)
  expect(await percent($)).toBeGreaterThan(moved)
})

test('a background command keeps the bar moving after the turn ended', async ($, on) => {
  on('turn.complete', async () => ({ text: 'ok' }) as never)
  const files = taskFiles(on)
  const clock = await session($, on)
  bash.answer = e => (e.tool === 'Bash' && e.run_in_background === true ? backgroundAnswer('long-test') : null)
  files.set('long-test', 'starting\n')
  await message($, 'run the tests')
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: fourSteps(1) } as never)
  await $.tool.call({ tool: 'Bash', ...BG } as never)
  await $.turn.complete({ reason: 'answer', answer: 'ok' } as never)
  const before = await percent($)
  await clock.advance(60_000)
  expect(await percent($)).toBeGreaterThan(before)
  // Its end stops the clock, while nothing else runs.
  files.set('long-test', 'starting\nok\n[exited with code 0]\n')
  await clock.advance(2000)
  const ended = await percent($)
  await clock.advance(5 * 60_000)
  expect(await percent($)).toBe(ended)
})

test('inside Le Fluff the band moves with the clock, and is written only when the drawing changed', async ($, on) => {
  const written: { path: string; text: string }[] = []
  on('fs.write', async (_, e) => {
    if (e.path.replace(/\\/g, '/').endsWith('/progress-desk.json')) written.push({ path: e.path, text: e.text })

    return { value: undefined } as never
  })
  on('turn.complete', async () => ({ text: 'ok' }) as never)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' })
  const alt = () => (JSON.parse(written.at(-1)!.text) as { rows: { alt: string }[] }).rows[0]?.alt ?? ''
  await message($, 'build it')
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: fourSteps(0) } as never)
  await clock.advance(1000)
  expect(alt()).toBe('Read: Tasks 0/4, 0%')
  await clock.advance(60_000)
  expect(alt()).toMatch(/^Read: Tasks 0\/4, 1[4-7]%$/)
  // Waiting for the person: nothing changes, so nothing is written.
  await $.turn.complete({ reason: 'answer', answer: 'ok' } as never)
  await clock.advance(1000)
  const count = written.length
  await clock.advance(60_000)
  expect(written.length).toBe(count)
})

test('as soon as the chat starts on a message the bar shows it and moves, and its list then shows its own place', async ($, on) => {
  const clock = await session($, on)
  await message($, 'fix the sound in the menu')
  let shown = await bar($)
  expect(shown).toContain('fix the sound in the menu')
  expect(shown).toContain('Working')
  expect(await percent($)).toBe(0)
  // Most lists come in the first 15 seconds; at 10 the bar is near a quarter.
  await clock.advance(10_000)
  const early = await percent($)
  expect(early).toBeGreaterThanOrEqual(22)
  expect(early).toBeLessThanOrEqual(26)
  // Its list of 4 takes over and shows its own place: the 10 seconds count for its first step. No change of plan.
  const said = (await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: fourSteps(0) } as never)) as { result?: unknown }
  expect(String(said.result)).toBe('Drawn: 0 of 4 steps done.')
  shown = await bar($)
  expect(shown).toContain('Tasks 0/4')
  expect(shown).toContain('Read')
  const own = await percent($)
  expect(own).toBeGreaterThanOrEqual(3)
  expect(own).toBeLessThanOrEqual(5)
})

test('a request without a list fills the whole bar with the time such a turn takes: a third at 15 seconds, most at 48', async ($, on) => {
  on('turn.complete', async () => ({ text: 'ok' }) as never)
  const clock = await session($, on)
  await message($, 'rename the button')
  await clock.advance(15_000)
  let p = await percent($)
  expect(p).toBeGreaterThanOrEqual(30)
  expect(p).toBeLessThanOrEqual(38)
  await clock.advance(33_000)
  p = await percent($)
  expect(p).toBeGreaterThanOrEqual(66)
  expect(p).toBeLessThanOrEqual(72)
  // Never full before its answer.
  await clock.advance(30 * 60_000)
  expect(await percent($)).toBeLessThanOrEqual(90)
  await $.turn.complete({ reason: 'answer', answer: 'ok' } as never)
  expect(await percent($)).toBe(100)
})

test('a list that comes late shows its own place, so 0 of 4 stays under a quarter and the count and the bar agree', async ($, on) => {
  const clock = await session($, on)
  await message($, 'make the menu faster')
  await clock.advance(60_000)
  expect(await percent($)).toBeGreaterThan(70)
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: fourSteps(0) } as never)
  // The minute counts for its first step, of a 75-second guess.
  let p = await percent($)
  expect(p).toBeGreaterThanOrEqual(14)
  expect(p).toBeLessThanOrEqual(17)
  await clock.advance(30 * 60_000)
  expect(await percent($)).toBeLessThan(25)
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: fourSteps(1) } as never)
  p = await percent($)
  expect(p).toBe(25)
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: fourSteps(4) } as never)
  expect(await percent($)).toBe(100)
})

test('a request that sends no list is Done with its answer', async ($, on) => {
  on('turn.complete', async () => ({ text: 'ok' }) as never)
  const clock = await session($, on)
  await message($, 'what does this button do')
  await clock.advance(5000)
  expect(await bar($)).toContain('Working')
  await $.turn.complete({ reason: 'answer', answer: 'ok' } as never)
  const shown = await bar($)
  expect(shown).toContain('what does this button do')
  expect(shown).toContain('Done')
  expect(await percent($)).toBe(100)
  // Outside Le Fluff it goes 20 seconds after the answer, as a finished list does.
  await clock.advance(21_000)
  expect(await bar($)).toBe('engine')
})

test('a turn that starts with no message and no list, such as a finished background job, says Carrying on', async ($, on) => {
  on('turn.complete', async () => ({ text: 'ok' }) as never)
  await session($, on)
  await message($, '<task-notification>the test ended</task-notification>', { kind: 'task-notification' })
  expect(await bar($)).toContain('Carrying on')
  await $.turn.complete({ reason: 'answer', answer: 'ok' } as never)
  // A Done row of an earlier message makes way for it too.
  await message($, '<task-notification>another one ended</task-notification>', { kind: 'task-notification' })
  const shown = await bar($)
  expect(shown).toContain('Carrying on')
  expect(shown).toContain('Working')
})

test("inside Le Fluff the message's row is no list on the helper card", async ($, on) => {
  const progress: string[] = []
  on('fs.write', async (_, e) => {
    if (e.path.replace(/\\/g, '/').endsWith('/progress.json')) progress.push(e.text)

    return { value: undefined } as never
  })
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\helper-1' })
  const steps = () => (JSON.parse(progress.at(-1)!) as { steps: unknown }).steps
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: open } as never)
  await clock.advance(1000)
  expect(steps()).not.toBeNull()
  await message($, 'look at the menu')
  expect(steps()).toBeNull()
})

test('inside Le Fluff the chat hands its bar over as drawn, with the clock, for the helper card and the phone', async ($, on) => {
  const handed = folder(on)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\helper-1' })
  type Bar = { percent: number; now: string; label: string } | null
  const bar = () => (handed.progress() as unknown as { bar: Bar }).bar
  await clock.advance(1000)
  expect(bar()).toBeNull()
  await message($, 'look at the menu')
  expect(bar()).toEqual({ percent: 0, now: 'look at the menu', label: 'Working' })
  await clock.advance(15_000)
  const moved = bar()!
  expect(moved.percent).toBeGreaterThanOrEqual(30)
  expect(moved.percent).toBeLessThanOrEqual(38)
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: fourSteps(1) } as never)
  await clock.advance(1000)
  expect(bar()).toMatchObject({ now: 'Fix', label: 'Tasks 1/4' })
  expect(bar()!.percent).toBeGreaterThanOrEqual(25)
})

test("a helper card draws the helper's own bar, which moves with its clock, and says Working for a turn without a list", async ($, on) => {
  const handed = folder(on)
  const files = leFluffFiles(on)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' })
  const progress = (more: Record<string, unknown> = {}) => ({
    steps: null,
    bar: { percent: 40, now: 'fix the menu', label: 'Working' },
    activity: '',
    contextPct: 12,
    tokens: 1000,
    costUsd: 0,
    started: Date.parse('2026-11-09T11:59:00Z'),
    updated: Date.parse('2026-11-09T11:59:30Z'),
    ...more,
  })
  files.set([helper({ progress: progress() })])
  await clock.advance(1000)
  let card = handed().panel!.rows.find(row => row.press)!
  expect(card.alt).toBe('Le Fluff: step 5 - sub 1: Sonnet 5.5 · high, Working, Working: fix the menu')
  expect(card.svg).toContain('>Working: fix the menu<')
  // 40% of the 376 pixels of its length, in the card's colour.
  expect(card.svg).toContain('width="150" height="4" rx="2" fill="#8f8cf4"')
  // With a list, the line names its step and the bar is the helper's own, past its count.
  files.set([helper({ progress: progress({ steps: { done: 1, total: 4, at: 2, now: 'Fix' }, bar: { percent: 31, now: 'Fix', label: 'Tasks 1/4' } }) })])
  await clock.advance(1000)
  card = handed().panel!.rows.find(row => row.press)!
  expect(card.svg).toContain('>Step 2 of 4: Fix<')
  expect(card.svg).toContain('width="117" height="4" rx="2" fill="#8f8cf4"')
  // A bar that is not one is left out.
  files.set([helper({ progress: progress({ bar: { percent: 900, now: 'x'.repeat(500), label: 7 } }) })])
  await clock.advance(1000)
  card = handed().panel!.rows.find(row => row.press)!
  expect(card.svg).toContain('width="376" height="4" rx="2" fill="#8f8cf4"')
})

test("a subagent's own list stays off the bar, and the panel shows what it is doing", async ($, on) => {
  await session($, on)
  await $.agent.spawn({ description: 'Fix it', subagentType: 'general-purpose', prompt: 'go', tool_use_id: 't1' } as never)

  await $.tool.call({ tool: LIST, items, agentId: 'a1' } as never)
  expect(await bar($)).not.toContain('Tasks')

  await $.tool.call({ tool: 'Read', file_path: 'C:\\repo\\src\\main.ts', agentId: 'a1' } as never)
  const ui = await $.ui.mount({
    plugin: 'progress-desk',
    surface: 'terminal',
    component: 'Pane',
    requestId: 'desk-agents',
    props: { title: 'Agents', isFocused: false, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
  } as never)
  expect((await ui.find({ type: 'Text', text: /Reading main\.ts/ }))?.text).toContain('Reading main.ts')
  await ui.unmount()
})

// One model request of the main chat: Sonnet 5.5, 1,000 new tokens in, 500 out, 20,000 read from the cache.
const request = ($: Engine, on: On) => {
  on('turn.step', async function* () {
    return {
      turnId: 't1',
      index: 0,
      answer: '',
      toolUses: [],
      usage: { model: 'claude-sonnet-5-5', input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 20_000, cache_creation_input_tokens: 0 },
    } as never
  })

  return async () => {
    const stream = $.turn.step({ turnId: 't1', index: 0, model: 'claude-sonnet-5-5', messageCount: 3 } as never)
    for await (const chunk of stream) void chunk
  }
}

test('inside Le Fluff the chat writes its own progress.json, and only when it changed', async ($, on) => {
  const handed = folder(on)
  const ask = request($, on)
  on('turn.complete', async () => ({ text: 'ok' }) as never)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\helper-1' })

  // Nothing yet: no steps, no activity, no numbers. The file says when this session began.
  await clock.advance(1000)
  const first = handed.progress()
  expect(first).toMatchObject({ steps: null, activity: '', contextPct: 0, tokens: 0, costUsd: 0, started: Date.parse('2026-11-09T12:00:00Z') })

  // A helper's own plan tool works: a helper is a main chat, only a subagent is turned away.
  await $.tool.call({
    tool: 'mcp__progress-desk__plan',
    steps: [
      { text: 'Read', status: 'completed' },
      { text: 'Write the test', status: 'in_progress' },
      { text: 'Ship', status: 'pending' },
    ],
  } as never)
  await $.tool.call({ tool: 'Read', file_path: 'C:\\repo\\src\\WorkflowCanvas.tsx' } as never)
  await ask()
  await clock.advance(1000)
  const p = handed.progress()
  expect(p.steps).toEqual({ done: 1, total: 3, at: 2, now: 'Write the test' })
  expect(p.activity).toBe('Reading WorkflowCanvas.tsx')
  // 1,000 + 20,000 + 500 of a 1M window is 2%; Sonnet 5.5 costs $2 / $10 / $0.1 per million.
  expect(p.tokens).toBe(21_500)
  expect(p.contextPct).toBe(2)
  expect(p.costUsd).toBe(0.01)
  expect(p.updated).toBeGreaterThan(first.updated)

  // Nothing changed: the file is not written again.
  const writes = handed.progressWrites()
  await clock.advance(5000)
  expect(handed.progressWrites()).toBe(writes)

  // The answer is done: nothing is going on now. The list moves on.
  await $.turn.complete({ reason: 'answer', answer: 'ok' } as never)
  await $.tool.call({ tool: 'mcp__ccd_turn__update_plan', advance: true } as never)
  await clock.advance(1000)
  const done = handed.progress()
  expect(done.activity).toBe('')
  expect(done.steps).toEqual({ done: 2, total: 3, at: 3, now: 'Ship' })

  // A subagent's request and tool call are not the chat's own.
  await $.agent.spawn({ description: 'Fix it', subagentType: 'general-purpose', prompt: 'go', tool_use_id: 't1' } as never)
  await $.tool.call({ tool: 'Grep', pattern: 'x', agentId: 'a1' } as never)
  await clock.advance(1000)
  expect(handed.progress().activity).toBe('')
})

test('outside Le Fluff no progress.json is written', async ($, on) => {
  let writes = 0
  on('fs.write', async () => {
    writes++

    return { value: undefined } as never
  })
  const ask = request($, on)
  on('turn.complete', async () => ({ text: 'ok' }) as never)
  const clock = await session($, on)
  await $.tool.call({ tool: LIST, items } as never)
  await $.tool.call({ tool: 'Read', file_path: 'C:\\repo\\a.ts' } as never)
  await ask()
  await $.turn.complete({ reason: 'answer', answer: 'ok' } as never)
  await clock.advance(5000)
  expect(writes).toBe(0)
})

test('a helper card shows its steps, what it does now, its numbers and a bar of its steps', async ($, on) => {
  const handed = folder(on)
  const files = leFluffFiles(on)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' })
  const progress = (more: Record<string, unknown> = {}) => ({
    steps: { done: 2, total: 5, at: 3, now: 'Write the test' },
    activity: 'Reading WorkflowCanvas.tsx',
    contextPct: 41,
    tokens: 82_000,
    costUsd: 1.2,
    started: Date.parse('2026-11-09T11:59:00Z'),
    updated: Date.parse('2026-11-09T11:59:30Z'),
    ...more,
  })
  files.set([helper({ progress: progress() })])
  await clock.advance(1000)
  let card = handed().panel!.rows.find(row => row.press)!
  expect(card.height).toBe(78)
  expect(card.alt).toBe('Le Fluff: step 5 - sub 1: Sonnet 5.5 · high, Working, Step 3 of 5: Write the test')
  expect(card.svg).toContain('>Step 3 of 5: Write the test<')
  expect(card.svg).toContain('>Reading WorkflowCanvas.tsx<')
  // Context, tokens, cost and the time from its start to now; its AI works, so the clock runs.
  expect(card.svg).toContain('ctx 41% · 82k  ≈$1.20  1:01')
  // The bar is 2 of 5 steps in the card's colour, of the 376 pixels of its length.
  expect(card.svg).toContain('width="150" height="4" rx="2" fill="#8f8cf4"')
  await clock.advance(2000)
  expect(handed().panel!.rows.find(row => row.press)!.svg).toContain('ctx 41% · 82k  ≈$1.20  1:03')

  // Its AI waits: no activity line, and the clock stands at its last news.
  files.set([helper({ state: 'waiting', progress: progress() })])
  await clock.advance(1000)
  card = handed().panel!.rows.find(row => row.press)!
  expect(card.svg).not.toContain('Reading WorkflowCanvas.tsx')
  expect(card.svg).toContain('0:30')

  // All steps done, and no steps at all: the bar then follows the context, grey, as a subagent's does.
  files.set([helper({ progress: progress({ steps: { done: 5, total: 5, at: 5, now: 'Ship' } }) })])
  await clock.advance(1000)
  expect(handed().panel!.rows.find(row => row.press)!.svg).toContain('>All steps done (5/5)<')
  files.set([helper({ progress: progress({ steps: null }) })])
  await clock.advance(1000)
  card = handed().panel!.rows.find(row => row.press)!
  expect(card.svg).toContain('Read AGENTS.md and fix the panel.')
  expect(card.svg).toContain('class="m" x="42" y="70" width="154" height="4"')
  expect(card.alt).toBe('Le Fluff: step 5 - sub 1: Sonnet 5.5 · high, Working')

  // A card without progress looks as before, and a ChatGPT helper never shows one.
  files.set([helper(), helper({ id: 'chat-2', ai: 'chatgpt', progress: progress() })])
  await clock.advance(1000)
  const cards = handed().panel!.rows.filter(row => row.press)
  expect(cards.map(row => row.height)).toEqual([58, 58])
  expect(cards[1]!.svg).not.toContain('ctx 41%')

  // A progress that is not one is left out, and numbers out of range are cut.
  files.set([helper({ progress: 'x' }), helper({ id: 'chat-3', progress: progress({ contextPct: 900, steps: { done: 9, total: 3, at: 99, now: 'x'.repeat(500) } }) })])
  await clock.advance(1000)
  const odd = handed().panel!.rows.filter(row => row.press)
  expect(odd[0]!.height).toBe(58)
  expect(odd[1]!.svg).toContain('ctx 100%')
  expect(odd[1]!.alt).toContain('All steps done (3/3)')
})

// The totals at the top of the panel: Cost, Tokens and Time add up the helper chats too.
// A subagent's request: Sonnet 5.5, 1,000 in, 500 out, 20,000 from the cache = 21,500 tokens, about $0.011.
const subagentRequest = ($: Engine, on: On) => {
  on('turn.step', async function* () {
    return {
      turnId: 't1',
      index: 0,
      answer: '',
      toolUses: [],
      usage: { model: 'claude-sonnet-5-5', input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 20_000, cache_creation_input_tokens: 0 },
    } as never
  })

  return async () => {
    const stream = $.turn.step({ turnId: 't1', index: 0, model: 'claude-sonnet-5-5', messageCount: 3, agentId: 'a1' } as never)
    for await (const chunk of stream) void chunk
  }
}

const helperProgress = (more: Record<string, unknown> = {}) => ({
  steps: null,
  activity: '',
  contextPct: 8,
  tokens: 82_000,
  costUsd: 1.2,
  started: Date.parse('2026-11-09T11:59:00Z'),
  updated: Date.parse('2026-11-09T11:59:30Z'),
  ...more,
})

test('the totals add up the helper chats: a closed one still counts, a ChatGPT one adds nothing', async ($, on) => {
  const handed = folder(on)
  const files = leFluffFiles(on)
  const ask = subagentRequest($, on)
  on('turn.complete', async () => ({ text: 'ok' }) as never)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' })
  const header = () => handed().panel!.rows[0]!.alt

  // A helper chat alone: its cost, its tokens, and its time from its start to now while its AI works.
  files.set([helper({ progress: helperProgress() })])
  await clock.advance(1000)
  expect(header()).toBe('≈$1.20, 82k tokens, 1:01')

  // A subagent beside it: the two add up, and the time runs from the first start to the last end.
  await $.agent.spawn({ description: 'Fix it', subagentType: 'general-purpose', prompt: 'go', tool_use_id: 't1' } as never)
  await ask()
  await clock.advance(1000)
  expect(header()).toBe('≈$1.21, 104k tokens, 1:02')

  // A helper that waits stands at its last news; the subagent that runs on is the last end.
  files.set([helper({ state: 'waiting', progress: helperProgress() })])
  await clock.advance(1000)
  expect(header()).toBe('≈$1.21, 104k tokens, 1:03')

  // The subagent ends: now the last end is the later of the two, and the clock stands still.
  await $.turn.complete({ reason: 'answer', answer: 'ok', agentId: 'a1' } as never)
  await clock.advance(3000)
  const stands = header()
  expect(stands).toBe('≈$1.21, 104k tokens, 1:03')
  await clock.advance(2000)
  expect(header()).toBe(stands)

  // The helper is closed and helpers.json drops it: what it cost still counts, and the time does not move.
  files.set(null)
  await clock.advance(2000)
  expect(header()).toBe(stands)
  files.set([])
  await clock.advance(2000)
  expect(header()).toBe(stands)

  // A ChatGPT helper has no numbers of its own to show, and adds nothing, even if a file said otherwise.
  // A Claude helper that sends no progress adds nothing either.
  files.set([
    helper({ id: 'chat-2', ai: 'chatgpt', progress: helperProgress({ tokens: 500_000, costUsd: 9 }) }),
    helper({ id: 'chat-3', progress: null }),
  ])
  await clock.advance(1000)
  expect(header()).toBe(stands)

  // A second Claude helper adds to the first, which is closed and still counts.
  files.set([helper({ id: 'chat-4', state: 'waiting', progress: helperProgress({ tokens: 10_000, costUsd: 0.4, started: Date.parse('2026-11-09T11:58:00Z'), updated: Date.parse('2026-11-09T11:58:20Z') }) })])
  await clock.advance(1000)
  expect(header()).toBe('≈$1.61, 114k tokens, 2:03')

  // A progress that is half written for a moment does not drop what the helper cost, and a number never goes down.
  files.set([helper({ id: 'chat-4', state: 'waiting', progress: null }), helper({ state: 'waiting', progress: helperProgress({ tokens: 1_000, costUsd: 0.1 }) })])
  await clock.advance(1000)
  expect(header()).toBe('≈$1.61, 114k tokens, 2:03')
})

test('the totals of a chat with no helper chat are those of its subagents alone', async ($, on) => {
  const handed = folder(on)
  const files = leFluffFiles(on)
  const ask = subagentRequest($, on)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' })
  await $.agent.spawn({ description: 'Fix it', subagentType: 'general-purpose', prompt: 'go', tool_use_id: 't1' } as never)
  await ask()
  await clock.advance(1000)
  const alone = handed().panel!.rows[0]!.alt
  expect(alone).toBe('≈$0.01, 22k tokens, 0:01')

  // helpers.json with a helper that has no progress, or a helper whose AI is ChatGPT, changes nothing.
  files.set([helper(), helper({ id: 'chat-2', ai: 'chatgpt', progress: helperProgress() })])
  await clock.advance(1000)
  expect(handed().panel!.rows[0]!.alt).toBe('≈$0.01, 22k tokens, 0:02')
})

test('outside Le Fluff the totals are those of the subagents, and the helper file is not read', async ($, on) => {
  const read: string[] = []
  on('fs.read', async (_, e) => {
    read.push(e.path)
    throw new Error('ENOENT')
  })
  on('ui.panes', async () => ({ value: [] }) as never)
  const ask = subagentRequest($, on)
  const clock = await session($, on)
  await $.agent.spawn({ description: 'Fix it', subagentType: 'general-purpose', prompt: 'go', tool_use_id: 't1' } as never)
  await ask()
  await clock.advance(1000)
  const ui = await $.ui.mount({
    plugin: 'progress-desk',
    surface: 'terminal',
    component: 'Pane',
    requestId: 'desk-agents',
    props: { title: 'Agents', isFocused: false, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
  } as never)
  const texts = (await ui.findAll({ type: 'Text' })).map(one => one.text ?? '')
  await ui.unmount()
  expect(texts.some(t => t.includes('≈$0.01') && t.includes('22k tokens'))).toBe(true)
  expect(read.some(path => path.includes('helpers.json'))).toBe(false)
})

test('in Hebrew the card is mirrored and its words are in Hebrew', { options: { language: 'he' } }, async ($, on) => {
  const handed = folder(on)
  const files = leFluffFiles(on)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' })
  files.set([helper({ progress: { steps: { done: 1, total: 4, at: 2, now: 'בדיקה' }, activity: '', contextPct: 10, tokens: 5000, costUsd: 0.5, started: 0, updated: 0 } })])
  await clock.advance(1000)
  const card = handed().panel!.rows.find(row => row.press)!
  expect(card.svg).toContain('שלב 2 מתוך 4: בדיקה')
  expect(card.svg).toContain('direction="rtl"')
})

// --- Shell commands in the background -------------------------------------------------------------------------

// Claude Code's answer to a shell call it moved to the background, and the file it writes the output to.
const taskDir = 'C:\\Users\\juliu\\AppData\\Local\\Temp\\claude\\proj\\sess\\tasks\\'
const backgroundAnswer = (id: string) => ({
  result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: id },
  text: `Command running in background with ID: ${id}. Output is being written to: ${taskDir}${id}.output. You will be notified when it completes — do not poll that file or sleep while waiting.`,
})

// The task files, as Claude Code writes them: `set` replaces a file's text. `reads` notes each read of a file's end.
function taskFiles(on: On) {
  const files = new Map<string, string>()
  const reads: { path: string; length: number | undefined }[] = []
  const bytes = (text: string) => new TextEncoder().encode(text)
  on('fs.stat', async (_, e) => {
    const text = files.get(e.path)
    if (text === undefined) throw new Error('ENOENT')

    return { value: { kind: 'file', size: bytes(text).length, mtimeMs: 0, isLink: false } } as never
  })
  const presses: { n: number; id: string }[] = []
  on('fs.read', async (_, e) => {
    if (e.path.replace(/\\/g, '/').endsWith('/presses/progress-desk.json')) return { value: JSON.stringify({ presses }) } as never
    const text = files.get(e.path)
    if (text === undefined) throw new Error('ENOENT')
    reads.push({ path: e.path, length: e.length })
    const all = bytes(text)
    const from = e.offset ?? 0

    return { value: new TextDecoder().decode(all.slice(from, e.length === undefined ? undefined : from + e.length)) } as never
  })

  return { set: (id: string, text: string) => files.set(`${taskDir}${id}.output`, text), reads, press: (id: string) => presses.push({ n: presses.length + 1, id }) }
}

const BG = { description: 'Run the app test in the background', command: 'npm run test:app', run_in_background: true }

test('a background command gets a card, and the exit line of its file ends it as Done', async ($, on) => {
  const handed = folder(on)
  const files = taskFiles(on)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' })
  // A call that runs in the background gets Claude Code's answer; one that runs in front gets its own output.
  const id = 'app-test'
  bash.answer = e => (e.tool === 'Bash' ? (e.run_in_background === true ? backgroundAnswer(id) : { result: { stdout: 'ok' }, text: 'ok' }) : null)
  expect(backgroundAnswer(id).text).toContain(taskDir + id + '.output')

  // Nothing runs: no head, no card.
  await clock.advance(1000)
  expect(handed().panel).toBeUndefined()

  // The call that moved to the background gives the card, and opens the panel once, as a subagent does.
  files.set(id, 'starting\n')
  await $.tool.call({ tool: 'Bash', ...BG } as never)
  await clock.advance(1000)
  let side = handed().panel!
  expect(side.rows.map(row => row.text ?? row.alt)).toEqual([
    '≈$0.00, 0 tokens, 0:00',
    'No subagents yet.',
    'Background commands · 1',
    'Run the app test in the background: Running, 0:01',
  ])
  const card = side.rows[3]!
  expect(card.width).toBe(440)
  expect(card.height).toBe(46)
  expect(card.svg).toContain('>Run the app test in the background<')
  expect(card.svg).toContain('>Running<')
  // The usual working mark, and the time since it started; Le Fluff is always dark.
  expect(card.svg).toContain('class="live"')
  expect(card.svg).toContain('>0:01<')
  expect(card.svg).not.toContain('prefers-color-scheme: dark')
  await clock.advance(3000)
  expect(handed().panel!.rows[3]!.svg).toContain('>0:04<')

  // The exit line, written last by Claude Code, ends it: Done. The card moves under Finished.
  files.set(id, 'starting\n12/12 passed\n\n[exited with code 0]\n')
  await clock.advance(1000)
  side = handed().panel!
  expect(side.rows.map(row => row.text ?? row.button?.label ?? row.alt)).toEqual([
    '≈$0.00, 0 tokens, 0:00',
    'No subagents yet.',
    '▾ Finished · 1',
    'Run the app test in the background: Done, 0:05',
  ])
  expect(side.rows[3]!.svg).toContain('>Done<')
  expect(side.rows[3]!.svg).toContain('stroke="#3B9C5F"')
  expect(side.rows[3]!.svg).not.toContain('class="live"')
  // Its clock stands still.
  await clock.advance(5000)
  expect(handed().panel!.rows[3]!.alt).toBe('Run the app test in the background: Done, 0:05')

  // The Finished head folds it away, as it does a finished subagent, and brings it back.
  files.press('done')
  await clock.advance(500)
  expect(handed().panel!.rows.map(row => row.text ?? row.button?.label ?? row.alt)).toEqual(['≈$0.00, 0 tokens, 0:00', 'No subagents yet.', '▸ Finished · 1'])
  files.press('done')
  await clock.advance(500)
  expect(handed().panel!.rows.length).toBe(4)
})

test('a failed command shows its exit code, a stopped one shows Stopped, and a foreground command has no card', async ($, on) => {
  const handed = folder(on)
  const files = taskFiles(on)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' })
  bash.answer = e =>
    e.tool === 'PowerShell' || e.tool === 'Bash'
      ? e.run_in_background === true
        ? backgroundAnswer(String(e.command))
        : { result: { stdout: 'Command running in background with ID: fake. Output is being written to: x.output' }, text: 'ok\nCommand running in background with ID: fake. Output is being written to: x.output' }
      : null

  // Running in front: no card, whatever it prints.
  await $.tool.call({ tool: 'Bash', command: 'cat log', description: 'Read a log' } as never)
  await $.tool.call({ tool: 'PowerShell', command: 'Get-Content log' } as never)
  // A subagent's own background command stays off the panel.
  files.set('sub', '')
  await $.tool.call({ tool: 'Bash', command: 'sub', run_in_background: true, agentId: 'a9' } as never)
  await clock.advance(1000)
  expect(handed().panel).toBeUndefined()

  // Two commands in the background: one with no words of its own (the start of the command shows), one fails, one is killed.
  files.set('one', 'x\n')
  files.set('two', 'x\n')
  files.set('three', 'x\n')
  await $.tool.call({ tool: 'PowerShell', command: 'one', run_in_background: true } as never)
  await $.tool.call({ tool: 'Bash', command: 'two', description: 'Build it', run_in_background: true } as never)
  await $.tool.call({ tool: 'Bash', command: 'three', description: 'Wait for CI', run_in_background: true } as never)
  await clock.advance(1000)
  let rows = handed().panel!.rows.map(row => row.text ?? row.button?.label ?? row.alt)
  expect(rows).toEqual([
    '≈$0.00, 0 tokens, 0:00',
    'No subagents yet.',
    'Background commands · 3',
    'Wait for CI: Running, 0:01',
    'Build it: Running, 0:01',
    'one: Running, 0:01',
  ])

  files.set('two', 'x\nerror: boom\n[exited with code 2]\n')
  files.set('three', 'x\n[killed]\n')
  await clock.advance(1000)
  const side = handed().panel!
  rows = side.rows.map(row => row.text ?? row.button?.label ?? row.alt)
  expect(rows).toEqual([
    '≈$0.00, 0 tokens, 0:00',
    'No subagents yet.',
    'Background commands · 1',
    'one: Running, 0:02',
    '▾ Finished · 2',
    'Wait for CI: Stopped, 0:02',
    'Build it: Failed, exit code 2, 0:02',
  ])
  const failed = side.rows[6]!
  expect(failed.svg).toContain('>Failed, exit code 2<')
  expect(failed.svg).toContain('stroke="#D0453F"')
  expect(side.rows[5]!.svg).toContain('>Stopped<')
  expect(side.rows[5]!.svg).not.toContain('class="live"')
})

test('TaskStop ends a command at once, and a command that was already over is left as it was', async ($, on) => {
  const handed = folder(on)
  const files = taskFiles(on)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1' })
  bash.answer = e => (e.tool === 'Bash' ? backgroundAnswer(String(e.command)) : null)
  files.set('a', 'x\n')
  files.set('b', 'x\n[exited with code 0]\n')
  await $.tool.call({ tool: 'Bash', command: 'a', description: 'Serve', run_in_background: true } as never)
  await $.tool.call({ tool: 'Bash', command: 'b', description: 'Quick', run_in_background: true } as never)
  await clock.advance(1000)
  expect(handed().panel!.rows.map(row => row.text ?? row.button?.label ?? row.alt)).toEqual([
    '≈$0.00, 0 tokens, 0:00',
    'No subagents yet.',
    'Background commands · 1',
    'Serve: Running, 0:01',
    '▾ Finished · 1',
    'Quick: Done, 0:01',
  ])
  await $.tool.call({ tool: 'TaskStop', task_id: 'a' } as never)
  await clock.advance(1000)
  const rows = handed().panel!.rows.map(row => row.text ?? row.button?.label ?? row.alt)
  expect(rows.slice(2)).toEqual(['▾ Finished · 2', 'Quick: Done, 0:01', 'Serve: Stopped, 0:01'])
})

test('only the end of the file is read, and only when it grew', async ($, on) => {
  const files = taskFiles(on)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1' })
  bash.answer = e => (e.tool === 'Bash' ? backgroundAnswer('big') : null)
  // A test log of 3 MB.
  files.set('big', 'line of a long test log\n'.repeat(130_000))
  await $.tool.call({ tool: 'Bash', command: 'big', run_in_background: true } as never)
  await clock.advance(10_000)
  // One look, of at most 256 bytes; the size did not change, so no more.
  expect(files.reads.length).toBe(1)
  expect(files.reads[0]!.length).toBeLessThanOrEqual(256)
  files.set('big', 'line of a long test log\n'.repeat(130_000) + 'more\n')
  await clock.advance(2000)
  expect(files.reads.length).toBe(2)
})

test('a command whose file never gets an end stops being shown as running after 12 hours', { timeoutMs: 170_000 }, async ($, on) => {
  on('ui.panes', async () => ({ value: [] }) as never)
  const clock = await session($, on)
  bash.answer = e => (e.tool === 'Bash' ? backgroundAnswer('lost') : null)
  const texts = async () => {
    const ui = await $.ui.mount({
      plugin: 'progress-desk',
      surface: 'terminal',
      component: 'Pane',
      requestId: 'desk-agents',
      props: { title: 'Agents', isFocused: false, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
    } as never)
    const found = (await ui.findAll({ type: 'Text' })).map(one => one.text ?? '')
    await ui.unmount()

    return found
  }
  // Its file is not there at all.
  await $.tool.call({ tool: 'Bash', command: 'lost', description: 'Lost one', run_in_background: true } as never)
  await clock.advance(60_000)
  expect(await texts()).toContain('  Running · 1:00')
  // The clock does not move more than 10,000 seconds at a time.
  for (let i = 0; i < 5; i++) await clock.advance(9000 * 1000)
  const found = await texts()
  expect(found).toContain('  Stopped · 12:00:01')
  expect(found.some(t => t.startsWith('Background commands'))).toBe(false)
})

test('the answer as plain text is enough, and a foreground answer that only starts like it is not', async ($, on) => {
  const handed = folder(on)
  const files = taskFiles(on)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1' })
  bash.answer = e => {
    if (e.tool !== 'Bash') return null

    return e.run_in_background === true
      ? { result: backgroundAnswer('txt').text }
      : { result: { stdout: 'The log said: Command running in background with ID: z9. Output is being written to: C:\\z9.output' } }
  }
  files.set('txt', 'x\n')
  await $.tool.call({ tool: 'Bash', command: 'a', run_in_background: true } as never)
  await $.tool.call({ tool: 'Bash', command: 'b' } as never)
  await clock.advance(1000)
  // No words of its own: the start of the command shows. The call that ran in front has no card.
  expect(handed().panel!.rows.map(row => row.text ?? row.alt)).toEqual(['≈$0.00, 0 tokens, 0:00', 'No subagents yet.', 'Background commands · 1', 'a: Running, 0:01'])
})

test('with the panel set to never, a command opens no panel; with /desk its card shows', { options: { autoOpen: 'never' } }, async ($, on) => {
  const handed = folder(on)
  const files = taskFiles(on)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1' })
  bash.answer = e => (e.tool === 'Bash' ? backgroundAnswer('n1') : null)
  files.set('n1', 'x\n')
  await $.tool.call({ tool: 'Bash', command: 'a', description: 'Wait', run_in_background: true } as never)
  await clock.advance(1000)
  expect(handed().panel).toBeUndefined()
  await desk($)
  expect(handed().panel!.rows.map(row => row.text ?? row.alt)).toContain('Wait: Running, 0:01')
})

test('outside Le Fluff the pane draws the commands, on the desktop and in the terminal, and the files are read as well', async ($, on) => {
  const files = taskFiles(on)
  on('ui.panes', async () => ({ value: [] }) as never)
  const opened: string[] = []
  const clock = await session($, on, {}, opened)
  bash.answer = e => (e.tool === 'Bash' ? backgroundAnswer(String(e.command)) : null)
  files.set('t1', 'x\n')
  files.set('t2', 'x\n')
  const props = { title: 'Agents', isFocused: false, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} }
  const mount = (surface: 'terminal' | 'desktop') =>
    $.ui.mount({ plugin: 'progress-desk', surface, component: 'Pane', requestId: 'desk-agents', props } as never)
  const texts = async (surface: 'terminal' | 'desktop') => {
    const ui = await mount(surface)
    const found = (await ui.findAll({ type: 'Text' })).map(one => one.text ?? '')
    const svgs = (await ui.findAll({ type: 'Svg' })).length
    const buttons = (await ui.findAll({ type: 'Button' })).map(one => one.text ?? '')
    await ui.unmount()

    return { found, svgs, buttons }
  }

  // With no command the pane is as before.
  const before = await texts('desktop')
  expect(before.found.some(t => t.startsWith('Background commands'))).toBe(false)

  await $.tool.call({ tool: 'Bash', command: 't1', description: 'Run the tests', run_in_background: true } as never)
  await $.tool.call({ tool: 'Bash', command: 't2', description: 'Build the app', run_in_background: true } as never)
  // The first command opens the pane, once.
  expect(opened).toEqual(['desk-agents'])
  await clock.advance(2000)
  const desktop = await texts('desktop')
  expect(desktop.found).toContain('Background commands · 2')
  // One drawing for each card, beside the others.
  expect(desktop.svgs).toBe(before.svgs + 2)
  const term = await texts('terminal')
  expect(term.found).toContain('Background commands · 2')
  expect(term.found.some(t => t.includes('Run the tests'))).toBe(true)
  expect(term.found.some(t => t.includes('Running'))).toBe(true)

  files.set('t1', 'x\n[exited with code 1]\n')
  await clock.advance(1000)
  const after = await texts('terminal')
  expect(after.found).toContain('Background commands · 1')
  expect(after.found.some(t => t.includes('Failed, exit code 1'))).toBe(true)
  expect(after.buttons).toContain('▾ Finished · 1')
})

test('in Hebrew the cards are mirrored and their words are in Hebrew', { options: { language: 'he' } }, async ($, on) => {
  const handed = folder(on)
  const files = taskFiles(on)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1' })
  bash.answer = e => (e.tool === 'Bash' ? backgroundAnswer(String(e.command)) : null)
  files.set('h1', 'x\n')
  files.set('h2', 'x\n[exited with code 3]\n')
  await $.tool.call({ tool: 'Bash', command: 'h1', description: 'בדיקה ברקע', run_in_background: true } as never)
  await $.tool.call({ tool: 'Bash', command: 'h2', description: 'בנייה', run_in_background: true } as never)
  await clock.advance(1000)
  const rows = handed().panel!.rows
  expect(rows.map(row => row.text ?? row.button?.label ?? row.alt)).toContain('פקודות ברקע · 1')
  const running = rows.find(row => row.alt?.startsWith('בדיקה ברקע'))!
  expect(running.svg).toContain('>פועלת<')
  expect(running.svg).toContain('direction="rtl"')
  // The little window moves to the right edge of the 440 pixels.
  expect(running.svg).toContain('translate(411,9)')
  const failed = rows.find(row => row.alt?.startsWith('בנייה'))!
  expect(failed.alt).toContain('נכשלה, קוד יציאה 3')
})

// --- Monitor watches, and the background commands of a subagent -----------------------------------------------

// Claude Code's answer to a Monitor call: the watch's task id and its time limit, and no file.
const monitorAnswer = (id: string, ms = 300_000) => ({
  result: { taskId: id, timeoutMs: ms },
  text: `Monitor started (task ${id}, expires in ${Math.round(ms / 1000)}s unless the source ends first; you get one notice at expiry — re-arm if you still need the watch).`,
})

// A task notification as Claude Code writes it: an event of a watch has no status, its end has one.
const notice = (id: string, parts: Record<string, string>) =>
  `<task-notification>\n<task-id>${id}</task-id>\n${Object.entries(parts)
    .map(([k, v]) => `<${k}>${v}</${k}>`)
    .join('\n')}\n</task-notification>`

const rowsOf = (handed: () => Handed) => handed().panel!.rows.map(row => row.text ?? row.button?.label ?? row.alt)

test('a Monitor watch of the main chat gets a card, and the card ends: by its notice, by its time limit, by TaskStop, by its file', async ($, on) => {
  const handed = folder(on)
  const files = taskFiles(on)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' })
  bash.answer = e => (e.tool === 'Monitor' ? monitorAnswer(String(e.command), Number(e.timeout_ms)) : null)

  await $.tool.call({ tool: 'Monitor', command: 'ci', description: 'CI checks', timeout_ms: 600_000 } as never)
  await $.tool.call({ tool: 'Monitor', command: 'log', description: 'Errors in the log', timeout_ms: 120_000 } as never)
  await clock.advance(1000)
  const side = handed().panel!
  expect(rowsOf(handed)).toEqual([
    '≈$0.00, 0 tokens, 0:00',
    'No subagents yet.',
    'Background commands · 2',
    'Errors in the log: Watching, 0:01',
    'CI checks: Watching, 0:01',
  ])
  expect(side.rows[4]!.svg).toContain('>Watching<')
  expect(side.rows[4]!.svg).toContain('class="live"')

  // An event of the watch ends nothing; its end notice does.
  const told = (text: string) => $.prompt.submit({ text, origin: { kind: 'task-notification' }, wait: false } as never)
  await told(notice('ci', { summary: 'Monitor event: "CI checks"', event: 'build: pass' }))
  await clock.advance(1000)
  expect(rowsOf(handed)).toContain('CI checks: Watching, 0:02')
  await told(notice('ci', { status: 'completed', summary: 'Monitor "CI checks" script completed (exit 0)' }))
  await clock.advance(1000)
  expect(rowsOf(handed)).toEqual([
    '≈$0.00, 0 tokens, 0:00',
    'No subagents yet.',
    'Background commands · 1',
    'Errors in the log: Watching, 0:03',
    '▾ Finished · 1',
    'CI checks: Done, 0:02',
  ])

  // No notice comes for the other: a minute after its 2 minutes its time is up for sure, so the card never runs for ever.
  await clock.advance(170_000)
  expect(rowsOf(handed)).toContain('Errors in the log: Watching, 2:53')
  await clock.advance(10_000)
  expect(rowsOf(handed).slice(2)).toEqual(['▾ Finished · 2', 'Errors in the log: Time is up, 3:01', 'CI checks: Done, 0:02'])

  // TaskStop ends one at once.
  await $.tool.call({ tool: 'Monitor', command: 'pr', description: 'PR comments', timeout_ms: 1_800_000 } as never)
  await clock.advance(1000)
  await $.tool.call({ tool: 'TaskStop', task_id: 'pr' } as never)
  await clock.advance(1000)
  expect(rowsOf(handed)).toContain('PR comments: Stopped, 0:01')

  // Once a shell command showed where the task files are, a watch's own file ends it too, here stopped by the person.
  bash.answer = e =>
    e.tool === 'Monitor' ? monitorAnswer(String(e.command), Number(e.timeout_ms)) : e.tool === 'Bash' ? backgroundAnswer('srv') : null
  files.set('srv', 'x\n')
  await $.tool.call({ tool: 'Bash', command: 'npm start', description: 'Serve', run_in_background: true } as never)
  files.set('port', 'up\n')
  await $.tool.call({ tool: 'Monitor', command: 'port', description: 'Port 3000', timeout_ms: 300_000 } as never)
  await clock.advance(1000)
  expect(rowsOf(handed)).toContain('Port 3000: Watching, 0:01')
  files.set('port', 'up\n\n[killed]\n')
  await clock.advance(1000)
  expect(rowsOf(handed)).toContain('Port 3000: Stopped, 0:02')
  expect(rowsOf(handed)).toContain('Serve: Running, 0:02')
})

test('a background command of a subagent shows under that subagent, and goes with it when it is folded away', async ($, on) => {
  const handed = folder(on)
  on('turn.complete', async () => ({ text: 'Fixed.' }) as never)
  on('ui.panes', async () => ({ value: [] }) as never)
  const files = taskFiles(on)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' })
  bash.answer = e => (e.tool === 'Bash' && e.run_in_background === true ? backgroundAnswer(String(e.command)) : null)
  await $.agent.spawn({ description: 'Fix it', subagentType: 'general-purpose', prompt: 'go', tool_use_id: 't1' } as never)
  files.set('sub-test', 'x\n')
  files.set('main-build', 'x\n')
  await $.tool.call({ tool: 'Bash', command: 'sub-test', description: 'Run its tests', run_in_background: true, agentId: 'a1' } as never)
  await $.tool.call({ tool: 'Bash', command: 'main-build', description: 'Build', run_in_background: true } as never)
  await clock.advance(1000)
  let rows = rowsOf(handed)
  // The subagent's command sits right under its card, the main chat's under its own head.
  const card = rows.findIndex(row => row?.startsWith('Fix it: '))
  expect(card).toBeGreaterThan(0)
  expect(rows[card + 1]).toBe('Run its tests: Running, 0:01')
  expect(rows.slice(card + 2)).toEqual(['Background commands · 1', 'Build: Running, 0:01'])
  // The same card, moved in, with a thin line from the subagent's card.
  const sub = handed().panel!.rows[card + 1]!
  expect(sub.svg).toContain('translate(18,0)')
  expect(sub.svg).toContain('>Run its tests<')

  // Its file ends it; the subagent ends; both go under Finished, the command still under its subagent.
  files.set('sub-test', 'x\n[exited with code 0]\n')
  await $.turn.complete({ agentId: 'a1', reason: 'answer', answer: 'Fixed.' } as never)
  await clock.advance(1000)
  rows = rowsOf(handed)
  const done = rows.indexOf('▾ Finished · 1')
  expect(done).toBeGreaterThan(0)
  expect(rows[done + 1]).toMatch(/^Fix it: /)
  expect(rows[done + 2]).toBe('Run its tests: Done, 0:02')

  // Folded away, its command goes with it.
  files.press('done')
  await clock.advance(500)
  rows = rowsOf(handed)
  expect(rows.at(-1)).toBe('▸ Finished · 1')
  expect(rows.some(row => row?.startsWith('Run its tests'))).toBe(false)

  // The terminal draws it under the subagent too, after a thin corner.
  files.press('done')
  await clock.advance(500)
  const ui = await $.ui.mount({
    plugin: 'progress-desk',
    surface: 'terminal',
    component: 'Pane',
    requestId: 'desk-agents',
    props: { title: 'Agents', isFocused: false, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
  } as never)
  const texts = (await ui.findAll({ type: 'Text' })).map(one => one.text ?? '')
  await ui.unmount()
  expect(texts).toContain('└')
  expect(texts.indexOf('Run its tests')).toBeGreaterThan(texts.indexOf('Fix it'))
})

test('a Monitor watch of a subagent shows under it too, and a notice in its own conversation ends it', async ($, on) => {
  const handed = folder(on)
  taskFiles(on)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1' })
  bash.answer = e => (e.tool === 'Monitor' ? monitorAnswer(String(e.command), 300_000) : null)
  await $.agent.spawn({ description: 'Watch CI', subagentType: 'general-purpose', prompt: 'go', tool_use_id: 't1' } as never)
  await $.tool.call({ tool: 'Monitor', command: 'w1', description: 'CI of the PR', timeout_ms: 300_000, agentId: 'a1' } as never)
  await clock.advance(1000)
  let rows = rowsOf(handed)
  const card = rows.findIndex(row => row?.startsWith('Watch CI: '))
  expect(rows[card + 1]).toBe('CI of the PR: Watching, 0:01')
  // A subagent's watch has no head of the main chat's commands.
  expect(rows.some(row => row?.startsWith('Background commands'))).toBe(false)

  // The notice comes into the subagent's own conversation, while its turn runs.
  const row = (text: string) => ({
    message: { type: 'user', role: 'user', isMeta: true, content: [{ type: 'text', text }] },
    door: 'delivery',
    origin: { kind: 'task-notification' },
    uuid: `u-${text.length}`,
    agentId: 'a1',
  })
  await $.session.append(row(notice('w1', { summary: 'Monitor event: "CI of the PR"', event: 'lint: pass' })) as never)
  await clock.advance(1000)
  expect(rowsOf(handed)[card + 1]).toBe('CI of the PR: Watching, 0:02')
  await $.session.append(row(notice('w1', { status: 'failed', summary: 'Monitor "CI of the PR" script failed (exit 3)' })) as never)
  await clock.advance(1000)
  rows = rowsOf(handed)
  expect(rows[card + 1]).toBe('CI of the PR: Failed, exit code 3, 0:02')
  expect(handed().panel!.rows[card + 1]!.svg).toContain('translate(18,0)')
})

test("a watch's file is found beside the scratchpad before any shell command, a quoted notice ends nothing, and no watch runs past 31 minutes", { timeoutMs: 60_000 }, async ($, on) => {
  const handed = folder(on)
  const files = taskFiles(on)
  // Claude Code keeps the task files in "tasks", beside the session's scratchpad folder.
  on('session.info', async () => ({ value: { transcriptPath: '', scratchpadDir: `${taskDir.slice(0, -'tasks\\'.length)}scratchpad` } }) as never)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' })
  bash.answer = e => (e.tool === 'Monitor' ? monitorAnswer(String(e.command), Number(e.timeout_ms)) : null)

  // No shell command named the folder; the watch's own file ends it all the same.
  files.set('ready', 'up\n')
  await $.tool.call({ tool: 'Monitor', command: 'ready', description: 'Server ready', timeout_ms: 60_000 } as never)
  await clock.advance(1000)
  expect(rowsOf(handed)).toContain('Server ready: Watching, 0:01')
  files.set('ready', 'up\n\n[exited with code 0]\n')
  await clock.advance(1000)
  expect(rowsOf(handed)).toContain('Server ready: Done, 0:02')

  // The chat's own answer that quotes a notice is no notice: the watch goes on.
  files.set('slow', '')
  await $.tool.call({ tool: 'Monitor', command: 'slow', description: 'Slow log', timeout_ms: 5_000 } as never)
  await $.session.append({
    message: { type: 'assistant', role: 'assistant', content: [{ type: 'text', text: notice('slow', { status: 'completed', summary: 'Monitor "Slow log" stream ended' }) }] },
    door: 'response',
    origin: { kind: 'model', model: 'claude-opus-5-5' },
    uuid: 'u-quote',
  } as never)
  await clock.advance(1000)
  expect(rowsOf(handed)).toContain('Slow log: Watching, 0:01')
  // Killed at its time limit: Time is up, from the file alone.
  await clock.advance(4000)
  files.set('slow', '\n[killed]\n')
  await clock.advance(1000)
  expect(rowsOf(handed)).toContain('Slow log: Time is up, 0:06')

  // An answer that gives no limit, and an hour asked: Claude Code stops a watch at 30 minutes, so its card ends a minute after.
  bash.answer = e => (e.tool === 'Monitor' ? { result: { taskId: String(e.command) }, text: monitorAnswer(String(e.command), 1_800_000).text } : null)
  await $.tool.call({ tool: 'Monitor', command: 'long', description: 'PR comments', timeout_ms: 3_600_000 } as never)
  await clock.advance(1_860_000)
  expect(rowsOf(handed)).toContain('PR comments: Watching, 31:00')
  await clock.advance(1000)
  expect(rowsOf(handed)).toContain('PR comments: Time is up, 31:01')
})

test('a turn that ends with steps still open says Waiting for you, and a turn that carries the list on takes it off', async ($, on) => {
  on('turn.complete', async () => ({ text: 'ok' }) as never)
  const clock = await session($, on)
  await message($, 'build it')
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: fourSteps(2) } as never)
  await clock.advance(20_000)
  expect(await bar($)).toContain('Tasks 2/4')
  const moved = await percent($)
  await $.turn.complete({ reason: 'answer', answer: 'Which one?' } as never)
  let shown = await bar($)
  expect(shown).toContain('Waiting for you · 2/4')
  expect(shown).toContain('Test')
  expect(shown).not.toContain('Tasks')
  // It stays while the chat waits, from the first second on, and the bar stands still.
  for (let i = 0; i < 4; i++) {
    await clock.advance(1000)
    expect(await bar($)).toContain('Waiting for you · 2/4')
  }
  await clock.advance(10 * 60_000)
  expect(await bar($)).toContain('Waiting for you · 2/4')
  expect(await percent($)).toBe(moved)
  // A finished background job starts a turn on the same list: it works again.
  await message($, '<task-notification>done</task-notification>', { kind: 'task-notification' })
  shown = await bar($)
  expect(shown).toContain('Tasks 2/4')
  expect(shown).not.toContain('Waiting')
})

test('a list whose steps are all ticked is Done at the end of the turn, never Waiting for you', async ($, on) => {
  on('turn.complete', async () => ({ text: 'ok' }) as never)
  const clock = await session($, on)
  await message($, 'fix the tabs')
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: finished } as never)
  await $.turn.complete({ reason: 'answer', answer: 'ok' } as never)
  await clock.advance(5000)
  const shown = await bar($)
  expect(shown).toContain('Done')
  expect(shown).not.toContain('Waiting')
})

test('a subagent that runs after the turn ended keeps the list working; once it ended and no turn came, the list waits', async ($, on) => {
  on('turn.complete', async () => ({ text: 'ok' }) as never)
  const clock = await session($, on)
  await message($, 'weigh the designs')
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: fourSteps(2) } as never)
  await $.agent.spawn({ description: 'Weigh it all', subagentType: 'Plan', prompt: 'go', tool_use_id: 't1' } as never)
  await $.turn.complete({ reason: 'answer', answer: 'The subagent weighs it.' } as never)
  await clock.advance(60_000)
  expect(await bar($)).toContain('Tasks 2/4')
  // The subagent ends; its report usually starts the next turn a moment later, so the bar waits a few seconds.
  await $.turn.complete({ agentId: 'a1', reason: 'answer', answer: 'report' } as never)
  await clock.advance(1000)
  expect(await bar($)).toContain('Tasks 2/4')
  await clock.advance(4000)
  expect(await bar($)).toContain('Waiting for you · 2/4')
})

test('a background command keeps the list working after the turn ended, and the list waits once it ended', async ($, on) => {
  on('turn.complete', async () => ({ text: 'ok' }) as never)
  const files = taskFiles(on)
  const clock = await session($, on)
  bash.answer = e => (e.tool === 'Bash' && e.run_in_background === true ? backgroundAnswer('long-test') : null)
  files.set('long-test', 'starting\n')
  await message($, 'run the tests')
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: fourSteps(1) } as never)
  await $.tool.call({ tool: 'Bash', ...BG } as never)
  await $.turn.complete({ reason: 'answer', answer: 'ok' } as never)
  await clock.advance(30_000)
  expect(await bar($)).toContain('Tasks 1/4')
  files.set('long-test', 'starting\nok\n[exited with code 0]\n')
  await clock.advance(6000)
  expect(await bar($)).toContain('Waiting for you · 1/4')
})

test("a subagent's report or a finished job that starts a turn while steps are open reminds the chat to tick them", async ($, on) => {
  await session($, on)
  await message($, 'weigh the designs')
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: fourSteps(2) } as never)
  const submit = async (origin: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    (((await $.prompt.submit({ text: 'x', origin, wait: false, ...extra } as never)) as { context?: string[] }).context ?? []).join(' ')

  // A subagent's report, as the engine hands it: another session's hidden message that starts a turn.
  const told = await submit({ kind: 'peer', handback: true }, { isMeta: true })
  expect(told).toContain('2 of 4 steps done')
  expect(told).toContain('at step 3, "Test"')
  expect(told).toContain('marked completed')
  expect(await submit({ kind: 'task-notification' })).toContain('2 of 4 steps done')
  // Delivered into a running turn, which keeps its own list in mind: nothing.
  expect(await submit({ kind: 'task-notification' }, { turnId: 'running' })).toBe('')
  // A slash command: nothing.
  expect(await submit({ kind: 'peer' }, { command: { name: 'desk', args: '' } })).toBe('')
  // The person's own message starts a new task: nothing.
  expect(await submit({ kind: 'composer' })).toBe('')
})

test('no reminder when the list is done, or when there is no list', async ($, on) => {
  await session($, on)
  const submit = async () =>
    (((await $.prompt.submit({ text: 'x', origin: { kind: 'peer' }, wait: false, isMeta: true } as never)) as { context?: string[] }).context ?? []).join(' ')
  expect(await submit()).toBe('')
  await message($, 'fix the tabs')
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: finished } as never)
  expect(await submit()).toBe('')
})

test('in the desktop app no reminder names the list, which the desktop keeps', async ($, on) => {
  await session($, on, { CLAUDE_CODE_ENTRYPOINT: 'claude-desktop' })
  await $.tool.call({ tool: LIST, items } as never)
  const reply = (await $.prompt.submit({ text: 'x', origin: { kind: 'peer' }, wait: false, isMeta: true } as never)) as { context?: string[] }
  expect(reply.context ?? []).toEqual([])
})

test('inside Le Fluff the band and the phone say Waiting for you, and the crab rests', async ($, on) => {
  on('turn.complete', async () => ({ text: 'ok' }) as never)
  const handed = folder(on)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1' })
  await message($, 'weigh the designs')
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: fourSteps(2) } as never)
  await clock.advance(1000)
  expect((handed.progress() as unknown as { bar: { label: string } }).bar.label).toBe('Tasks 2/4')
  await $.turn.complete({ reason: 'answer', answer: 'Which one?' } as never)
  await clock.advance(1000)
  expect((handed.progress() as unknown as { bar: { label: string } }).bar.label).toBe('Waiting for you · 2/4')
  const row = handed().rows[0]!
  expect(row.alt).toContain('Waiting for you · 2/4')
})

test('in Russian Waiting for you has its own words', { options: { language: 'ru' } }, async ($, on) => {
  on('turn.complete', async () => ({ text: 'ok' }) as never)
  await session($, on)
  await message($, 'build it')
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: fourSteps(2) } as never)
  await $.turn.complete({ reason: 'answer', answer: 'ok' } as never)
  expect(await bar($)).toContain('Ждёт вас · 2/4')
})

test('in Hebrew Waiting for you has its own words', { options: { language: 'he' } }, async ($, on) => {
  on('turn.complete', async () => ({ text: 'ok' }) as never)
  await session($, on)
  await message($, 'build it')
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: fourSteps(2) } as never)
  await $.turn.complete({ reason: 'answer', answer: 'ok' } as never)
  expect(await bar($)).toContain('ממתין לך · 2/4')
})

// /goal, as a real run showed it (Claude Code 2.1.330): the person types /goal, and the turn starts with Claude Code's
// own words around the goal. Every check of the goal happens inside that one turn; goal-loop counts the tries.
const GOAL_TEXT = 'Each answer is one number, one more than before. Met once an answer is 3. Stop after 5 tries.'

async function goal($: Engine, condition = GOAL_TEXT) {
  await $.prompt.submit({ text: `/goal ${condition}`, origin: { kind: 'composer' }, wait: false, command: { name: 'goal', args: condition } } as never)
  await $.turn.start({ text: `<local-command-stdout>Goal set: ${condition}</local-command-stdout>`, turnId: `t${++turns}` } as never)
}

/** goal-loop's goal as the test sets it; null: goal-loop is not loaded. */
function goalLoop(on: On) {
  const held: { run: Record<string, unknown> | null } = { run: null }
  on('state.get', { plugin: 'goal-loop' } as never, (() => ({ value: { value: held.run, version: 1 } })) as never)
  return held
}

test('/goal shows the goal itself as the title of the bar, without Claude Code\'s marks', async ($, on) => {
  await session($, on)
  await goal($)
  const shown = await bar($)
  expect(shown).toContain('Goal: Each answer is one number')
  expect(shown).not.toContain('local-command')
  expect(shown).not.toContain('Goal set')
  expect(shown).toContain('Working')
})

test('a goal Claude proposed and the person approved starts the bar with the goal too', async ($, on) => {
  await session($, on)
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: open } as never)
  await $.prompt.submit({ text: 'Goal set: the docs are up to date', origin: { kind: 'auto-continuation' }, wait: false } as never)
  await $.turn.start({ text: 'Goal set: the docs are up to date', turnId: `t${++turns}` } as never)
  const shown = await bar($)
  expect(shown).toContain('Goal: the docs are up to date')
  expect(shown).not.toContain('Tell the user')
})

test('with goal-loop the bar says which try it is, fills by the tries, and says when the evaluator checks', async ($, on) => {
  const held = goalLoop(on)
  on('turn.complete', async () => ({ text: 'ok' }) as never)
  await session($, on)
  await goal($)
  held.run = { condition: GOAL_TEXT, tries: 1, limit: 5, stage: 'working' }
  expect(await bar($)).toContain('Try 1/5')

  held.run = { condition: GOAL_TEXT, tries: 3, limit: 5, stage: 'working' }
  let shown = await bar($)
  expect(shown).toContain('Try 3/5')
  // Two tries of five are behind: the bar is at least 40% full.
  expect(Number(/(\d+)%/.exec(shown)![1])).toBeGreaterThanOrEqual(40)

  held.run = { condition: GOAL_TEXT, tries: 3, limit: 5, stage: 'checking' }
  expect(await bar($)).toContain('Checking goal · 3/5')

  // With a list, the list fills the bar, and the try stands before it.
  held.run = { condition: GOAL_TEXT, tries: 4, limit: 5, stage: 'working' }
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: open } as never)
  expect(await bar($)).toContain('Try 4/5 · Tasks 1/2')

  // The end: the turn ends once the goal is met.
  held.run = { condition: GOAL_TEXT, tries: 4, limit: 5, stage: 'met' }
  await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: finished } as never)
  await $.turn.complete({ reason: 'answer', answer: 'ok' } as never)
  shown = await bar($)
  expect(shown).toContain('Goal met')
  expect(shown).toContain('100%')
})

test('a goal that was not met ends the bar with Goal not met', async ($, on) => {
  const held = goalLoop(on)
  on('turn.complete', async () => ({ text: 'ok' }) as never)
  await session($, on)
  await goal($, 'make it fast, stop after 2 tries')
  held.run = { condition: 'make it fast, stop after 2 tries', tries: 2, limit: 2, stage: 'failed' }
  await $.turn.complete({ reason: 'answer', answer: 'ok' } as never)
  expect(await bar($)).toContain('Goal not met')
})

test('without goal-loop, a goal with no limit, and an ended goal the person moved on from, the bar is as before', async ($, on) => {
  const held = goalLoop(on)
  await session($, on)
  await goal($, 'the docs are up to date')
  held.run = { condition: 'the docs are up to date', tries: 2, limit: null, stage: 'working' }
  expect(await bar($)).toContain('Try 2')
  held.run = { condition: 'the docs are up to date', tries: 2, limit: null, stage: 'met', isHidden: true }
  await message($, 'thanks, now the menu')
  const shown = await bar($)
  expect(shown).toContain('Working')
  expect(shown).not.toContain('Try')
})

// The Agents panel closes by itself once nothing in it runs any more, and opens again with the next one.
test('inside Le Fluff the panel closes by itself 15 seconds after the last subagent ended, and opens again with the next', async ($, on) => {
  const handed = folder(on)
  on('turn.complete', async () => ({ text: 'Fixed.' }) as never)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' })
  await $.agent.spawn({ description: 'Fix it', subagentType: 'general-purpose', prompt: 'go', tool_use_id: 't1' } as never)
  await clock.advance(3000)
  expect(handed().panel).toBeDefined()

  // The subagent ends; a little later the panel is still there, with the finished card.
  await $.turn.complete({ agentId: 'a1', reason: 'answer', answer: 'Fixed.' } as never)
  await clock.advance(10_000)
  expect(handed().panel).toBeDefined()
  // Quiet for 15 seconds: it closes.
  await clock.advance(7000)
  expect(handed().panel).toBeUndefined()

  // The next subagent opens it again by itself.
  await $.agent.spawn({ description: 'Test it', subagentType: 'general-purpose', prompt: 'go', tool_use_id: 't2' } as never)
  expect(handed().panel).toBeDefined()
})

test('a subagent that starts within the wait keeps the panel open', async ($, on) => {
  const handed = folder(on)
  on('turn.complete', async () => ({ text: 'Fixed.' }) as never)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' })
  await $.agent.spawn({ description: 'Fix it', subagentType: 'general-purpose', prompt: 'go', tool_use_id: 't1' } as never)
  await clock.advance(2000)
  await $.turn.complete({ agentId: 'a1', reason: 'answer', answer: 'Fixed.' } as never)
  await clock.advance(10_000)
  await $.agent.spawn({ description: 'Test it', subagentType: 'general-purpose', prompt: 'go', tool_use_id: 't2' } as never)
  // The new one runs: the wait starts again only when it ends.
  await clock.advance(30_000)
  expect(handed().panel).toBeDefined()
})

test('a panel the person opened to look at what finished stays open', async ($, on) => {
  const handed = folder(on)
  on('turn.complete', async () => ({ text: 'Fixed.' }) as never)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' })
  await $.agent.spawn({ description: 'Fix it', subagentType: 'general-purpose', prompt: 'go', tool_use_id: 't1' } as never)
  await clock.advance(1000)
  await $.turn.complete({ agentId: 'a1', reason: 'answer', answer: 'Fixed.' } as never)
  await clock.advance(20_000)
  expect(handed().panel).toBeUndefined()
  // Opened again by hand while nothing runs: it stays.
  await desk($)
  await clock.advance(60_000)
  expect(handed().panel).toBeDefined()
})

test('a helper chat that works or waits for the person keeps the panel open; once it stops, the panel closes', async ($, on) => {
  const handed = folder(on)
  const files = leFluffFiles(on)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' })
  files.set([helper()])
  await clock.advance(2000)
  expect(handed().panel).toBeDefined()
  files.set([{ ...helper(), state: 'waiting' }])
  await clock.advance(30_000)
  expect(handed().panel).toBeDefined()
  files.set([{ ...helper(), state: 'stopped' }])
  await clock.advance(20_000)
  expect(handed().panel).toBeUndefined()
})

test('with closeAfter 0 the panel stays open', { options: { closeAfter: 0 } }, async ($, on) => {
  const handed = folder(on)
  on('turn.complete', async () => ({ text: 'Fixed.' }) as never)
  const clock = await session($, on, { LEFLUFF_BAND: 'C:\\bands\\chat-1', LEFLUFF_BAND_BUTTONS: '1' })
  await $.agent.spawn({ description: 'Fix it', subagentType: 'general-purpose', prompt: 'go', tool_use_id: 't1' } as never)
  await clock.advance(1000)
  await $.turn.complete({ agentId: 'a1', reason: 'answer', answer: 'Fixed.' } as never)
  await clock.advance(60_000)
  expect(handed().panel).toBeDefined()
})

test('outside Le Fluff the pane closes the same way', async ($, on) => {
  const panes: string[] = []
  on('ui.panes', async () => ({ value: panes.map(id => ({ id })) }) as never)
  on('ui.close', async (_, e) => {
    const at = panes.indexOf((e as { id: string }).id)
    if (at >= 0) panes.splice(at, 1)

    return { value: undefined } as never
  })
  on('turn.complete', async () => ({ text: 'Fixed.' }) as never)
  const opened: string[] = []
  const clock = await session($, on, {}, opened)
  await $.agent.spawn({ description: 'Fix it', subagentType: 'general-purpose', prompt: 'go', tool_use_id: 't1' } as never)
  expect(opened).toEqual(['desk-agents'])
  panes.push('desk-agents')
  await clock.advance(2000)
  await $.turn.complete({ agentId: 'a1', reason: 'answer', answer: 'Fixed.' } as never)
  await clock.advance(20_000)
  expect(panes).toEqual([])
  // The next subagent opens it again.
  await $.agent.spawn({ description: 'Test it', subagentType: 'general-purpose', prompt: 'go', tool_use_id: 't2' } as never)
  expect(opened).toEqual(['desk-agents', 'desk-agents'])
})

// A goal whose turn ends while background work runs: Claude Code holds the check back (2026-12-09, Claude Code 2.1.330).
test('a turn that ends while the goal check waits for background work is not Done: the bar says Check waits', async ($, on) => {
  const held = goalLoop(on)
  on('turn.complete', async () => ({ text: 'ok' }) as never)
  const clock = await session($, on)
  await goal($, 'build it, stop after 7 tries')
  held.run = { condition: 'build it, stop after 7 tries', tries: 1, limit: 7, stage: 'held' }
  await $.turn.complete({ reason: 'answer', answer: 'started' } as never)
  let shown = await bar($)
  expect(shown).toContain('Check waits · 1/7')
  expect(shown).not.toContain('Done')
  // It stays: no Done comes later either.
  await clock.advance(30_000)
  expect(await bar($)).toContain('Check waits · 1/7')

  // The background work ends and wakes the chat: the goal stays the title, and Claude works again.
  held.run = { condition: 'build it, stop after 7 tries', tries: 1, limit: 7, stage: 'working' }
  await message($, '<task-notification>done</task-notification>', { kind: 'task-notification' })
  shown = await bar($)
  expect(shown).toContain('Goal: build it, stop after 7 tries')
  expect(shown).toContain('Try 1/7')
})

test('a turn that carries a finished goal row on names the goal, not Carrying on', async ($, on) => {
  const held = goalLoop(on)
  on('turn.complete', async () => ({ text: 'ok' }) as never)
  await session($, on)
  await goal($, 'the docs are up to date')
  held.run = { condition: 'the docs are up to date', tries: 1, limit: null, stage: 'checking' }
  await $.turn.complete({ reason: 'answer', answer: 'ok' } as never)
  held.run = { condition: 'the docs are up to date', tries: 2, limit: null, stage: 'working' }
  await message($, '<task-notification>done</task-notification>', { kind: 'task-notification' })
  const shown = await bar($)
  expect(shown).toContain('Goal: the docs are up to date')
  expect(shown).not.toContain('Carrying on')
})

// Many tries in one go (2026-12-22): Claude Code counts only the stops, so Claude gives the try with its list.
const planned = async ($: Engine, more: Record<string, unknown> = {}) =>
  String(((await $.tool.call({ tool: 'mcp__progress-desk__plan', steps: open, ...more } as never)) as { result?: unknown }).result)

test('a list without the try is asked for it while a goal with a number of tries runs', async ($, on) => {
  const held = goalLoop(on)
  await session($, on)
  expect(await planned($)).not.toContain('send try')
  await goal($, 'make it nice, stop after 30 tries')
  held.run = { condition: 'make it nice', tries: 1, limit: 30, stage: 'working' }
  expect(await planned($)).toContain('Goal of 30 tries: send try with the list')
  expect(await planned($, { try: 2 })).not.toContain('send try')
  held.run = { condition: 'make it nice', tries: 1, limit: null, stage: 'working' }
  expect(await planned($)).not.toContain('send try')
})

test('a try that stands still for 30 tool calls is asked for once, and again only 30 calls later', async ($, on) => {
  const held = goalLoop(on)
  const clock = await session($, on)
  await goal($, 'make it nice, stop after 30 tries')
  held.run = { condition: 'make it nice', tries: 4, limit: 30, stage: 'working' }
  await planned($, { try: 4 })
  await clock.advance(1000)
  const call = async () => (((await $.tool.call({ tool: 'Bash', command: 'ls' } as never)) as { context?: string[] }).context ?? []).join(' ')
  const asked: number[] = []
  for (let i = 1; i <= 62; i++) if ((await call()).includes('still shows try 4')) asked.push(i)
  expect(asked).toEqual([31, 61])
  // A new try starts the count over, and the last try is not asked about.
  held.run = { condition: 'make it nice', tries: 30, limit: 30, stage: 'working' }
  await clock.advance(1000)
  for (let i = 0; i < 35; i++) expect(await call()).not.toContain('still shows')
})

test('without goal-loop the bar shows the try the list gives, keeps it, and drops it with the next message', async ($, on) => {
  await session($, on)
  await planned($, { try: 12, tries: 30 })
  expect(await bar($)).toContain('Try 12/30 · Tasks 1/2')
  await planned($)
  expect(await bar($)).toContain('Try 12/30 · Tasks 1/2')
  await planned($, { try: 13 })
  expect(await bar($)).toContain('Try 13/30')
  await message($, 'something else', { kind: 'composer' })
  await planned($)
  expect(await bar($)).not.toContain('Try')
})
