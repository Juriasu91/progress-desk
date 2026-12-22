// Based on savvy-progress by johnnyvizz (MIT, see LICENSE): its bar and agents panel, fed by the chat's to-do list.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { AgentRun, BgCommand, Flow, GoalView, Panel, Phase, PlannedTask, PlanStatus, PlanStep } from '../types'

const flow = atom({ plugin: 'progress-desk', key: 'flow' } as const, null)
const agents = atom({ plugin: 'progress-desk', key: 'agents' } as const, [])
const panel = atom({ plugin: 'progress-desk', key: 'panel' } as const, {
  isCompact: false,
  isDoneCollapsed: false,
  autoOpenedFor: '',
})
const now = atom({ plugin: 'progress-desk', key: 'now' } as const, 0)
const plan = atom({ plugin: 'progress-desk', key: 'plan' } as const, [])
const work = atom({ plugin: 'progress-desk', key: 'work' } as const, { isTurnOn: false, workedMs: 0, tickAt: 0, isWorking: false })
const commands = atom({ plugin: 'progress-desk', key: 'commands' } as const, [])
const shownInLeFluff = atom({ plugin: 'progress-desk', key: 'shownInLeFluff' } as const, 0)

const PANE = 'desk-agents'
const MAX_TASKS = 200
const MAX_TITLE = 120
// How long a finished list stays on screen.
const HOLD_MS = 20_000
// The bar moves on inside the step in front with the time the chat works on it, against a guess: the average of the
// steps done before in this list, or for a list's first step 75 seconds, the middle step time in the author's chats
// (2026-11-29). It fills fast at first and slower once the step runs past the guess, up to 90% of the step; the rest
// comes with the tick. Time in which the chat only waits for the person does not count.
const STEP_GUESS_MS = 75_000
const STEP_GUESS_MIN_MS = 10_000
const STEP_CAP = 0.9
const STEP_PACE = 1.5
// The bar a turn starts with while the chat has sent no list: the first words of the message, moved by the clock
// over the whole bar against 48 seconds, the middle time of a turn without a list in the author's chats (2026-11-29).
// A list that comes then shows its own place, the time since the message counting for its first step, so the count
// and the bar always agree ("0 of 5" stays under a fifth); the bar can go back once, when the list comes.
const ROW_GUESS_MS = 48_000
const ACCENT = '#8f8cf4'
const DONE = '#5fbf8f'

// ---------------------------------------------------------------------------
// Language: the `language` option, else Claude Code's `language` setting, else the
// process locale; English when nothing says Hebrew or Russian.

type Lang = 'en' | 'ru' | 'he'

const STRINGS = {
  en: {
    pane: 'Agents',
    cost: 'Cost',
    tokens: 'Tokens',
    time: 'Time',
    collapse: 'Collapse',
    expand: 'Expand',
    running: 'Running',
    finished: 'Finished',
    planned: 'Planned',
    empty: 'No subagents yet.',
    round: 'round',
    failed: 'error',
    after: 'after',
    tokensWord: 'tokens',
    agentsCount: 'agents',
    isRunning: 'running',
    isFinished: 'finished',
    isPlanned: 'planned',
    opened: 'Agents panel opened.',
    closed: 'Agents panel closed.',
    done: 'Done',
    finishing: 'Finishing',
    waiting: 'Waiting for you',
    working: 'Working',
    carryingOn: 'Carrying on',
    goal: 'Goal',
    goalTry: 'Try',
    goalChecking: 'Checking goal',
    goalPaused: 'Goal paused',
    goalHeld: 'Check waits',
    goalMet: 'Goal met',
    goalNotMet: 'Goal not met',
    plan: 'Plan',
    design: 'Design',
    tasks: 'Tasks',
    review: 'Review',
    helpers: 'Helper chats',
    helperChat: 'helper chat',
    helperWorking: 'Working',
    helperWaits: 'Waits',
    helperStopped: 'Stopped',
    busy: 'running',
    ctx: 'ctx',
    step: 'Step',
    of: 'of',
    allStepsDone: 'All steps done',
    commands: 'Background commands',
    command: 'Command',
    cmdRunning: 'Running',
    cmdFailed: 'Failed, exit code',
    cmdFailedNoCode: 'Failed',
    cmdStopped: 'Stopped',
    watch: 'Watch',
    watching: 'Watching',
    timeUp: 'Time is up',
    tier: { light: 'light', medium: 'medium', careful: 'careful', heavy: 'heavy', fable: 'fable', other: 'other' },
    effort: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
  },
  ru: {
    pane: 'Агенты',
    cost: 'Стоимость',
    tokens: 'Токены',
    time: 'Время',
    collapse: 'Свернуть',
    expand: 'Развернуть',
    running: 'Работают',
    finished: 'Завершены',
    planned: 'Запланированы',
    empty: 'Субагентов пока нет.',
    round: 'раунд',
    failed: 'ошибка',
    after: 'после',
    tokensWord: 'токенов',
    agentsCount: 'агентов',
    isRunning: 'работает',
    isFinished: 'завершён',
    isPlanned: 'запланирована',
    opened: 'Панель агентов открыта.',
    closed: 'Панель агентов закрыта.',
    done: 'Готово',
    finishing: 'Завершение',
    waiting: 'Ждёт вас',
    working: 'В работе',
    goal: 'Цель',
    goalTry: 'Попытка',
    goalChecking: 'Проверка цели',
    goalPaused: 'Цель на паузе',
    goalHeld: 'Проверка ждёт',
    goalMet: 'Цель достигнута',
    goalNotMet: 'Цель не достигнута',
    carryingOn: 'Продолжаю',
    plan: 'План',
    design: 'Дизайн',
    tasks: 'Задачи',
    review: 'Ревью',
    helpers: 'Чаты-помощники',
    helperChat: 'чат-помощник',
    helperWorking: 'Работает',
    helperWaits: 'Ждёт',
    helperStopped: 'Остановлен',
    busy: 'в работе',
    ctx: 'ctx',
    step: 'Шаг',
    of: 'из',
    allStepsDone: 'Все шаги выполнены',
    commands: 'Фоновые команды',
    command: 'Команда',
    cmdRunning: 'Работает',
    cmdFailed: 'Ошибка, код выхода',
    cmdFailedNoCode: 'Ошибка',
    cmdStopped: 'Остановлена',
    watch: 'Наблюдение',
    watching: 'Следит',
    timeUp: 'Время вышло',
    tier: { light: 'light', medium: 'medium', careful: 'careful', heavy: 'heavy', fable: 'fable', other: 'other' },
    effort: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
  },
  he: {
    pane: 'סוכנים',
    cost: 'עלות',
    tokens: 'טוקנים',
    time: 'זמן',
    collapse: 'כיווץ',
    expand: 'הרחבה',
    running: 'פועלים',
    finished: 'הסתיימו',
    planned: 'מתוכננים',
    empty: 'עדיין אין סוכנים.',
    round: 'סבב',
    failed: 'שגיאה',
    after: 'אחרי',
    tokensWord: 'טוקנים',
    agentsCount: 'סוכנים',
    isRunning: 'פועל',
    isFinished: 'הסתיים',
    isPlanned: 'מתוכנן',
    opened: 'חלונית הסוכנים נפתחה.',
    closed: 'חלונית הסוכנים נסגרה.',
    done: 'הושלם',
    finishing: 'לקראת סיום',
    waiting: 'ממתין לך',
    working: 'בעבודה',
    goal: 'מטרה',
    goalTry: 'ניסיון',
    goalChecking: 'בודק את המטרה',
    goalPaused: 'המטרה מושהית',
    goalHeld: 'הבדיקה ממתינה',
    goalMet: 'המטרה הושגה',
    goalNotMet: 'המטרה לא הושגה',
    carryingOn: 'ממשיך',
    plan: 'תכנון',
    design: 'עיצוב',
    tasks: 'משימות',
    review: 'בדיקה',
    helpers: 'צ׳אטים עוזרים',
    helperChat: 'צ׳אט עוזר',
    helperWorking: 'עובד',
    helperWaits: 'ממתין',
    helperStopped: 'נעצר',
    busy: 'בעבודה',
    ctx: 'הקשר',
    step: 'שלב',
    of: 'מתוך',
    allStepsDone: 'כל השלבים הושלמו',
    commands: 'פקודות ברקע',
    command: 'פקודה',
    cmdRunning: 'פועלת',
    cmdFailed: 'נכשלה, קוד יציאה',
    cmdFailedNoCode: 'נכשלה',
    cmdStopped: 'נעצרה',
    watch: 'מעקב',
    watching: 'עוקב',
    timeUp: 'הזמן נגמר',
    tier: { light: 'קל', medium: 'בינוני', careful: 'זהיר', heavy: 'כבד', fable: 'פייבל', other: 'אחר' },
    effort: { low: 'נמוך', medium: 'בינוני', high: 'גבוה', xhigh: 'גבוה מאוד', max: 'מקסימלי' },
  },
} as const

// Module scope is fine here: session.start sets it again on every (re)load.
let lang: Lang = 'en'
const tr = () => STRINGS[lang]

// Hebrew draws every row mirrored: crab and title on the right, numbers on the left.
const isRtl = () => lang === 'he'

// Tier and effort words as shown; anything unknown shows as it came.
const tierWord = (tier: string): string => (tr().tier as Record<string, string>)[tier] ?? tier
const effortWord = (effort: string): string => (tr().effort as Record<string, string>)[effort] ?? effort

const isRussian = (v: unknown): boolean => typeof v === 'string' && /^(ru|russian|рус)/i.test(v.trim())
const isHebrew = (v: unknown): boolean => typeof v === 'string' && /^(he|iw|hebrew|עברית)/i.test(v.trim())
const langOf = (v: unknown): Lang => (isHebrew(v) ? 'he' : isRussian(v) ? 'ru' : 'en')

async function detectLang($: EngineInterface, option: unknown): Promise<Lang> {
  if (option === 'en' || option === 'ru' || option === 'he') return option
  try {
    const settings = (await $.settings.read()) as Record<string, unknown>
    if (typeof settings.language === 'string' && settings.language.trim()) return langOf(settings.language)
  } catch {
    // No settings: fall through to the locale.
  }
  const locale = (await $.env.get('LC_ALL')) || (await $.env.get('LC_MESSAGES')) || (await $.env.get('LANG'))
  return langOf(locale)
}

// ---------------------------------------------------------------------------
// The bar follows the to-do list Claude already keeps, whichever tool it keeps it with:
// the desktop app's task list, TodoWrite, or TaskCreate/TaskUpdate in the terminal.

type Args = Record<string, unknown>

const PLAN_TOOL = 'mcp__ccd_turn__update_plan'
const WRAP_TOOL = 'mcp__ccd_turn__wrap_up'
const OWN_TOOL = 'mcp__progress-desk__plan'
const LIST_TOOLS = new Set([OWN_TOOL, PLAN_TOOL, WRAP_TOOL, 'TodoWrite', 'TaskCreate', 'TaskUpdate'])
// Tool calls in a turn with no list seen before Claude is reminded once.
const NUDGE_AFTER = 2
const NUDGE =
  'Progress bar: no to-do list has reached it for this task. If this task has 2 or more steps, call mcp__progress-desk__plan with every step in order, and again as each one finishes.'

// A goal with a number of tries ("stop after 30 tries"): Claude often does many tries in one go, and Claude Code itself
// only counts how often Claude stopped. So Claude gives the try with its list, and is asked for it when it did not.
const askTry = (g: GoalView): string => `Goal of ${g.limit} tries: send try with the list, the number of the try you are on now, and send the list again when each new try starts.`
/** Tool calls of the main chat without a new try before Claude is asked again. */
const TRY_AFTER = 30
let tryCalls = 0
let triesSeen = 0
const lateTry = (g: GoalView): string =>
  `Progress bar: this goal of ${g.limit} tries still shows try ${g.tries}. If you are on a later one, call ${OWN_TOOL} with the same steps and try set to it.`

/** Whether Claude is asked now for the try it is on: a goal with a number of tries runs, and its try stood still for long. */
const isTryLate = (): boolean => {
  const g = goalNow
  if (!isGoalOn(g) || !g.limit || g.tries !== triesSeen) {
    triesSeen = isGoalOn(g) ? g.tries : 0
    tryCalls = 0
    return false
  }
  if (g.tries >= g.limit || ++tryCalls < TRY_AFTER) return false
  tryCalls = 0
  return true
}

const triesIn = (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 999 ? v : undefined)

let turnCalls = 0
let isListSeen = false
let isNudged = false

// A message from a person starts a new task, so the list of the one before leaves the bar when its turn
// starts, and the bar comes back with the list for this one. A finished background job, a message from
// another session and a slash command that starts no turn keep the list: they carry on the same work.
// `sdk`: the desktop app, which hands over what the person typed through the Agent SDK.
const PERSON = new Set(['composer', 'bridge', 'channel', 'slack-ping', 'sdk'])
let isNewTask = false

// The desktop app keeps its own to-do list (update_plan), and the bar follows that one there. A second list of the
// mod's own beside it, worded differently, made the bar flip between the two. So in the desktop app the mod's
// list tool is not offered, and once a chat used the desktop's list, the mod's is refused in it.
let inDesktop = false
let hasDesktopList = false
const DESKTOP_ONLY = 'This chat keeps its to-do list with mcp__ccd_turn__update_plan, and the bar follows that one. Keep it there only.'

// A list sent again with other steps but no new step done: the bar jumps to another list. The chat is asked to keep its steps.
const REPLAN =
  'Progress bar: these are other steps than in the list before, with no new step done, so the bar jumped to another list. ' +
  'Keep the same steps from call to call; change them only when the plan really changed.'

// Whether the main chat's turn runs now. A list with every step ticked says Finishing while it runs, and Done
// once the turn is over, so Done never shows while the chat still works.
let isTurnOn = false

// /goal. Claude Code starts the turn of a goal with its own words around it ("<local-command-stdout>Goal set: …", or
// "A session-scoped Stop hook is now active with condition: …"), so the bar's title is the goal itself: "Goal: …".
// While the goal runs, Claude Code checks it each time Claude tries to stop and sends Claude back to work when it is
// not met, all inside one turn. goal-loop, when it is loaded, counts those tries; the bar then says "Try 2/5", fills by
// the tries a goal allows when Claude sent no list, says "Checking goal" while the evaluator looks, and at the end
// "Goal met" or "Goal not met" in place of Done.
const GOAL_SET = /^(?:<local-command-stdout>)?Goal set: ([\s\S]*?)(?:<\/local-command-stdout>[\s\S]*)?$/
const GOAL_HOOK = /A session-scoped Stop hook is now active with condition: "([\s\S]*?)"\. Briefly/

/** The bar's title for a turn that /goal started; null for any other turn. */
const goalTitleOf = (text: string): string | null => {
  const condition = oneLine(GOAL_SET.exec(text.trim())?.[1] ?? GOAL_HOOK.exec(text)?.[1] ?? '')
  return condition ? `${tr().goal}: ${condition}` : null
}

/** A turn's text as a title, without the marks Claude Code puts around a command's output. */
const plainTitle = (text: string): string => oneLine(text.replace(/<\/?local-command-(?:stdout|stderr)>/g, ' '))

const GOAL = { plugin: 'goal-loop', key: 'run' } as const
/** goal-loop's goal as last read; null without goal-loop, or with no goal. Read before each drawing. */
let goalNow: GoalView | null = null
/** The try the bar's row last started its clock for. */
let goalTries = 0

const isGoalOn = (g: GoalView | null): g is GoalView =>
  !!g && !g.isHidden && (g.stage === 'working' || g.stage === 'checking' || g.stage === 'held' || g.stage === 'paused')

/** The bar's title for a goal: "Goal: <the goal>". */
const goalTitleFor = (g: GoalView): string => `${tr().goal}: ${oneLine(g.condition)}`

async function readGoal($: EngineInterface): Promise<GoalView | null> {
  try {
    const g = (await $.state.get(GOAL)).value as GoalView | null | undefined
    goalNow = g && typeof g === 'object' && typeof g.tries === 'number' && typeof g.stage === 'string' && !g.isHidden ? g : null
  } catch {
    // goal-loop is not loaded.
    goalNow = null
  }
  return goalNow
}

// Each new try starts the clock of the bar's row again, so the try in front fills its own part of the bar.
async function followGoal($: EngineInterface): Promise<void> {
  const g = await readGoal($)
  const tries = isGoalOn(g) ? g.tries : 0
  if (tries === goalTries) return
  goalTries = tries
  if (tries < 2) return
  const at = await $.clock.now()
  await update($, flow, prev => (prev?.isRow && !prev.isFinished ? { ...prev, startedAt: workedAt(at) } : prev))
}

// A list with steps still open, while nothing goes on (no turn of the main chat, no subagent, no background
// command or watch), says Waiting for you: the chat's answer is out, and the steps go on only with the person.
// At the end of a turn it says so at once. When the last subagent or command ends after the turn, only after a few
// quiet seconds, because a subagent's report starts the next turn a moment after the subagent ended. It keeps
// saying so while it stays quiet.
const WAIT_AFTER_MS = 3_000
// When the last thing that went on ended; 0 while something goes on, and when nothing went on since this start.
let quietSince = 0
let isLoud = false

const isOpenList = (f: Flow | null): f is Flow => !!f && !f.isRow && !f.isFinished && !f.isFinishing && f.done < f.total

async function noteWaiting($: EngineInterface, at: number, isQuiet: boolean, isTurnEnd: boolean): Promise<void> {
  if (!isQuiet) {
    isLoud = true
    quietSince = 0
  } else if (isLoud || isTurnEnd) {
    isLoud = false
    quietSince = at
  }
  const f = await read($, flow)
  if (!isOpenList(f)) return
  const waits = isQuiet && (!!f.isWaiting || isTurnEnd || (quietSince > 0 && at - quietSince >= WAIT_AFTER_MS))
  if (!!f.isWaiting === waits) return
  await update($, flow, prev => (isOpenList(prev) ? { ...prev, isWaiting: waits } : prev))
}

// Whether the bar's chat looks busy: its crab works and its pixels twinkle fast.
const isBusyFlow = (f: Flow): boolean => !f.isFinished && !f.isWaiting && (f.running > 0 || !!f.isFinishing)

// What a turn that carries a list on is told, when the list still has open steps: a subagent's report or a finished
// background job often ends the step in front, and the bar stays behind when the chat answers without ticking it.
const carryOnNote = (f: Flow, steps: PlanStep[]): string => {
  const shown = steps.findIndex(step => step.status === 'in_progress')
  const at = (shown >= 0 ? shown : steps.findIndex(step => step.status === 'pending')) + 1
  return (
    `Progress bar: your to-do list is still open, ${f.done} of ${f.total} steps done` +
    (at > 0 ? `, at step ${at}, "${f.title}"` : '') +
    '. Before your answer, send the list again with every step this turn finishes marked completed.'
  )
}

// The chat's working time in this process: it runs while a turn of the main chat, a background command or a
// subagent runs. Counted at each turn's start and end and once a second (see workClock).
let workedMs = 0
let workTickAt = 0
let isWorkingNow = false
const workedAt = (at: number): number => workedMs + (isWorkingNow && workTickAt ? Math.max(0, at - workTickAt) : 0)

const oneLine = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '')
const statusOf = (v: unknown): PlanStatus => (v === 'in_progress' || v === 'completed' ? v : 'pending')

const fromItems = (items: unknown[]): PlanStep[] =>
  items
    .flatMap((raw): PlanStep[] => {
      const item = (raw && typeof raw === 'object' ? raw : {}) as Args
      const text = oneLine(item.content)
      return text ? [{ text, status: statusOf(item.status) }] : []
    })
    .slice(0, MAX_TASKS)

// The desktop app's task list: a whole new list, or a change to the current one.
const fromPlanCall = (prev: PlanStep[], args: Args): PlanStep[] | null => {
  if (Array.isArray(args.items)) return fromItems(args.items)
  const steps = prev.map(step => ({ ...step }))
  if (args.advance === true) {
    const at = steps.findIndex(step => step.status === 'in_progress')
    if (at >= 0) steps[at]!.status = 'completed'
    const next = steps.find(step => step.status === 'pending')
    if (next) next.status = 'in_progress'
  }
  for (const n of Array.isArray(args.done) ? args.done : []) {
    const step = steps[Number(n) - 1]
    if (step) step.status = 'completed'
  }
  const started = steps[Number(args.start) - 1]
  if (started) started.status = 'in_progress'
  return steps
}

const fromTaskUpdate = (prev: PlanStep[], args: Args, isHidden: boolean): PlanStep[] | null => {
  const id = oneLine(args.taskId)
  const at = prev.findIndex(step => step.id === id)
  if (args.status === 'deleted') return at >= 0 ? prev.filter((_, i) => i !== at) : null
  const subject = oneLine(args.subject)
  if (at < 0) return subject ? [...kept(prev, isHidden), { text: subject, status: statusOf(args.status), id }] : null
  return prev.map((step, i) =>
    i === at
      ? { ...step, ...(subject ? { text: subject } : {}), ...(args.status ? { status: statusOf(args.status) } : {}) }
      : step,
  )
}

// Whether a whole list sent while another one is on the bar has other steps and no new step done. A list after a
// finished one, or after the bar went off at a new message, is a new task, not a change.
const isReplan = (before: Flow | null, prev: PlanStep[], steps: PlanStep[]): boolean => {
  if (!before || before.isFinished || before.isFinishing || before.isRow) return false
  const done = (list: PlanStep[]) => list.filter(step => step.status === 'completed').length
  const words = (list: PlanStep[]) => list.map(step => step.text).join('\n')
  return done(steps) <= done(prev) && words(steps) !== words(prev)
}

// A finished list is over: the next task starts a new one.
const unfinished = (steps: PlanStep[]): PlanStep[] => (steps.every(step => step.status === 'completed') ? [] : steps)

// What a new step is added to: nothing while the bar is off, as after a new message, so it starts a new list.
const kept = (steps: PlanStep[], isHidden: boolean): PlanStep[] => (isHidden ? [] : unfinished(steps))

// The new list after a list tool's call, or null when the call changes nothing. While the bar is off, a change
// to a step of the old list brings that list back, and a new step starts a new one.
const nextSteps = (tool: string, prev: PlanStep[], args: Args, result: unknown, isHidden = false): PlanStep[] | null => {
  if (tool === OWN_TOOL) {
    if (!Array.isArray(args.steps)) return null
    return fromItems(args.steps.map(step => ({ content: (step as Args)?.text, status: (step as Args)?.status })))
  }
  if (tool === PLAN_TOOL) return fromPlanCall(prev, args)
  // Wrapping up a list that is off the bar does not bring it back.
  if (tool === WRAP_TOOL) return prev.length && !isHidden ? prev.map(step => ({ ...step, status: 'completed' })) : null
  if (tool === 'TodoWrite') return Array.isArray(args.todos) ? fromItems(args.todos) : null
  if (tool === 'TaskUpdate') return fromTaskUpdate(prev, args, isHidden)
  const text = oneLine(args.subject)
  if (!text) return null
  const id = (result as { task?: { id?: unknown } } | undefined)?.task?.id
  return [...kept(prev, isHidden), { text, status: 'pending', ...(typeof id === 'string' ? { id } : {}) }]
}

const toFlow = (steps: PlanStep[]): Flow | null => {
  if (steps.length === 0) return null
  const done = steps.filter(step => step.status === 'completed').length
  const running = steps.filter(step => step.status === 'in_progress').length
  const shown = steps.find(step => step.status === 'in_progress') ?? steps.find(step => step.status === 'pending') ?? steps[steps.length - 1]
  return {
    title: clip(shown?.text ?? '', MAX_TITLE),
    total: steps.length,
    done,
    running,
    phase: 'delegate',
    isFinished: done === steps.length && !isTurnOn,
    isFinishing: done === steps.length && isTurnOn,
    tasks: [],
  }
}

// The step clock of a list that was just sent: a new list starts it; a tick notes how long the ticked steps took,
// and starts it again for the next step. A list from before a reload, whose clock this process never ran, starts over.
const timeSteps = (before: Flow | null, f: Flow, worked: number): Flow => {
  if (before?.isRow && !before.isFinished && before.startedAt !== undefined && before.startedAt <= worked) {
    return { ...f, startedAt: before.startedAt, stepsMs: [], guessMs: STEP_GUESS_MS }
  }
  if (!before || before.isFinished || before.isFinishing || before.startedAt === undefined || before.startedAt > worked) {
    return { ...f, startedAt: worked, stepsMs: [], guessMs: STEP_GUESS_MS }
  }
  let stepsMs = before.stepsMs ?? []
  let startedAt = before.startedAt
  const ticked = f.done - before.done
  if (ticked > 0) {
    const each = (worked - startedAt) / ticked
    stepsMs = [...stepsMs, ...Array.from({ length: ticked }, () => each)].slice(-50)
    startedAt = worked
  } else if (ticked < 0) startedAt = worked
  const guessMs = stepsMs.length ? Math.max(STEP_GUESS_MIN_MS, stepsMs.reduce((a, b) => a + b, 0) / stepsMs.length) : STEP_GUESS_MS
  return { ...f, startedAt, stepsMs, guessMs }
}

// The flow as it is drawn now: how far the clock moved the step in front.
const moving = (f: Flow, worked: number): Flow => {
  if (f.isFinished || f.isFinishing || f.done >= f.total || f.startedAt === undefined || !f.guessMs) return f
  const t = Math.max(0, worked - f.startedAt)
  return { ...f, fill: Math.floor(STEP_CAP * (1 - Math.exp((-STEP_PACE * t) / f.guessMs)) * 100) / 100 }
}

// Counts the working time up to now, and notes whether the chat works from now on.
async function workClock($: EngineInterface, isTurnEnd = false): Promise<void> {
  const at = await $.clock.now()
  const wasWorking = isWorkingNow
  if (isWorkingNow && workTickAt) workedMs += Math.max(0, at - workTickAt)
  workTickAt = at
  // Only the main chat's own shell commands count, as before Monitor watches and a subagent's commands had cards: a watch
  // may wait for half an hour, and a subagent counts as long as it runs.
  const list = await read($, agents)
  const cmds = await read($, commands)
  const isBusy = list.some(a => a.status === 'running') || cmds.some(c => c.status === 'running' && !c.kind && !c.agentId)
  isWorkingNow = isTurnOn || isBusy
  // Kept in the session's state, so a reload of the mod goes on where it was; written only while something counts.
  if (wasWorking || isWorkingNow) await update($, work, () => ({ isTurnOn, workedMs, tickAt: workTickAt, isWorking: isWorkingNow }))
  // A watch keeps the chat from waiting for the person too, though its time does not count.
  const isQuiet = !isTurnOn && !list.some(a => a.status === 'running') && !cmds.some(c => c.status === 'running')
  await noteWaiting($, at, isQuiet, isTurnEnd)
}

let holdTimer: { cancel: () => void } | null = null

async function applySteps($: EngineInterface, steps: PlanStep[], tries: { now?: number; of?: number } = {}): Promise<void> {
  const before = await read($, flow)
  const at = await $.clock.now()
  await update($, plan, () => steps)
  const counted = toFlow(steps)
  const timed = counted && timeSteps(before, counted, workedAt(at))
  // The try stays from the list before when this one does not name it.
  const tryNow = tries.now ?? before?.tryNow
  const tryOf = tries.of ?? before?.tryOf
  const tryAt = tries.now ? at : before?.tryAt
  const shown = timed && (tryNow ? { ...timed, tryNow, ...(tryOf ? { tryOf } : {}), ...(tryAt ? { tryAt } : {}) } : timed)
  await update($, flow, () => shown)
  await update($, now, () => at)
  holdTimer?.cancel()
  holdTimer = null
  // Inside a Le Fluff that draws this mod's buttons, a finished list stays until its ✕ is pressed there.
  if (shown?.isFinished && !hasButtons) {
    holdTimer = $.clock.after(HOLD_MS, () => {
      holdTimer = null
      void update($, flow, () => null)
    })
  }
}

// The bar of a turn while the chat has sent no list: shown at once, also in Le Fluff's band, and moved by the clock.
async function showRow($: EngineInterface, title: string): Promise<void> {
  holdTimer?.cancel()
  holdTimer = null
  const at = await $.clock.now()
  const row: Flow = {
    title: clip(title, MAX_TITLE),
    total: 1,
    done: 0,
    running: 1,
    phase: 'delegate',
    isFinished: false,
    tasks: [],
    isRow: true,
    startedAt: workedAt(at),
    stepsMs: [],
    guessMs: ROW_GUESS_MS,
  }
  await update($, flow, () => row)
  await update($, now, () => at)
  if (leFluff) {
    await handOver($)
    await writeProgress($)
  }
}

// A turn that sent no list is Done with its answer, as a list is.
async function finishRow($: EngineInterface, f: Flow): Promise<void> {
  await update($, flow, () => ({ ...f, done: f.total, running: 0, isFinished: true }))
  holdTimer?.cancel()
  holdTimer = null
  if (!hasButtons) {
    holdTimer = $.clock.after(HOLD_MS, () => {
      holdTimer = null
      void update($, flow, () => null)
    })
  }
}

// The list leaves the bar; it is kept, so the chat can carry it on. Le Fluff's band is written at once.
async function hideBar($: EngineInterface): Promise<void> {
  holdTimer?.cancel()
  holdTimer = null
  await update($, flow, () => null)
  if (leFluff) {
    await handOver($)
    await writeProgress($)
  }
}

// What a subagent is doing, in a few words, read from the tool call it just made.
const fileName = (p: string): string => p.split(/[\\/]/).filter(Boolean).pop() ?? 'a file'

const activity = (tool: string, args: Args): string => {
  const file = (verb: string, key = 'file_path') => `${verb} ${fileName(oneLine(args[key]))}`
  if (tool.startsWith('mcp__')) return `Using ${(tool.split('__').pop() ?? tool).replace(/[-_]+/g, ' ')}`
  switch (tool) {
    case 'Read':
      return file('Reading')
    case 'Write':
      return file('Writing')
    case 'Edit':
    case 'MultiEdit':
      return file('Editing')
    case 'NotebookEdit':
      return file('Editing', 'notebook_path')
    case 'Grep':
    case 'Glob':
      return oneLine(args.pattern) ? `Searching for "${clip(oneLine(args.pattern), 40)}"` : 'Searching files'
    case 'Bash':
    case 'PowerShell':
      return oneLine(args.description) ? `Running: ${oneLine(args.description)}` : 'Running a command'
    case 'WebSearch':
      return `Searching the web: ${oneLine(args.query)}`
    case 'WebFetch':
      return `Opening ${/^https?:\/\/([^/]+)/.exec(oneLine(args.url))?.[1] ?? 'a web page'}`
    case 'Skill':
      return `Using the ${oneLine(args.skill) || 'a'} skill`
    case 'Agent':
    case 'Task':
      return 'Starting a subagent'
    default:
      return `Using ${tool}`
  }
}

const triesOf = (g: GoalView): string => (g.limit ? `${g.tries}/${g.limit}` : String(g.tries))

const label = (f: Flow): string => {
  const s = tr()
  const g = goalNow
  if (f.isFinished) return g?.stage === 'met' ? s.goalMet : g?.stage === 'failed' ? s.goalNotMet : s.done
  if (isGoalOn(g)) {
    if (g.stage === 'checking') return `${s.goalChecking} · ${triesOf(g)}`
    if (g.stage === 'paused') return `${s.goalPaused} · ${triesOf(g)}`
    if (g.stage === 'held') return `${s.goalHeld} · ${triesOf(g)}`
    if (f.isRow) return `${s.goalTry} ${triesOf(g)}`
    return `${s.goalTry} ${triesOf(g)} · ${plainLabel(f)}`
  }
  // Without goal-loop's count, as in a chat of a Team account, where Claude Code lets no mod see its checks: the try from the list.
  if (f.tryNow && !f.isFinishing) return `${s.goalTry} ${f.tryOf ? `${f.tryNow}/${f.tryOf}` : f.tryNow} · ${plainLabel(f)}`
  return plainLabel(f)
}

const plainLabel = (f: Flow): string => {
  const s = tr()
  if (f.isFinished) return s.done
  if (f.isFinishing) return s.finishing
  if (f.isWaiting) return `${s.waiting} · ${f.done}/${f.total}`
  if (f.isRow) return s.working
  if (f.phase === 'plan') return s.plan
  if (f.phase === 'design') return s.design
  const count = f.total ? `${f.done}/${f.total}` : `${f.running} ${s.busy}`
  return `${f.phase === 'review' ? s.review : s.tasks} ${count}`
}

// The part of the bar up to step `n` of the list, fractions too.
const partOf = (f: Flow, n: number): number => (f.total ? Math.min(f.total, n) / f.total : 0)

const ratio = (f: Flow): number => {
  if (f.isFinished || f.isFinishing) return 1
  const g = goalNow
  if (f.isRow && isGoalOn(g) && g.limit) return Math.min(0.99, (Math.min(g.tries, g.limit) - 1 + (f.fill ?? 0)) / g.limit)
  return partOf(f, f.done + (f.fill ?? 0))
}

// How many parts the bar has: the steps of the list, or the tries a goal allows while Claude sent no list.
const partsOf = (f: Flow): number => (f.isRow && isGoalOn(goalNow) && goalNow.limit ? goalNow.limit : f.total)

// Deterministic noise so the dither does not shimmer between redraws.
const noise = (x: number, y: number): number => {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453
  return s - Math.floor(s)
}

// The whole row is one SVG: the desktop wraps sibling elements onto new lines,
// so title, bar, percent and the crab live in one drawing; only the count and
// the dismiss are Buttons beside it.
const H = 22
const BAR_H = 16
const CRAB_W = 26
// The crab's drawing grid is 30 units wide, props included.
const CRAB_BOX = 30
const CELL = 3
const FONT = "-apple-system,BlinkMacSystemFont,'SF Pro Text','Segoe UI',sans-serif"

const xml = (s: string): string =>
  s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c)

const clip = (s: string, max: number): string => (s.length > max ? s.slice(0, Math.max(1, max - 1)) + '…' : s)

// CJK, fullwidth forms and emoji advance about 1em; at 0.56em a Chinese title was sized at half its width and the bar drew over it.
// 中日韩文字、全角标点和 emoji 约占 1em；按 0.56em 算时中文标题宽度被低估近一半，进度条会压到标题上。
const WIDE =
  /[\u1100-\u115F\u2E80-\u303E\u3041-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uA960-\uA97F\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF01-\uFF60\uFFE0-\uFFE6\u{1F300}-\u{1FAFF}\u{20000}-\u{3FFFD}]/u

// Rough advance of system UI text, in em; good enough to size the title's slot.
const charEm = (ch: string): number =>
  WIDE.test(ch) ? 1 : /[\s.,:;'|!il1()[\]]/.test(ch) ? 0.3 : /[A-ZА-ЯЁmwшщжюМШЩЖЮ@%]/.test(ch) ? 0.72 : 0.56

const textWidth = (s: string, size: number): number => [...s].reduce((w, ch) => w + charEm(ch) * size, 0)

// Cuts `s` to fit `maxW` pixels, with an ellipsis when it had to cut.
const fitText = (s: string, size: number, maxW: number): string => {
  if (textWidth(s, size) <= maxW) return s
  let out = ''
  for (const ch of s) {
    if (textWidth(out + ch + '…', size) > maxW) break
    out += ch
  }
  return out + '…'
}

const rowSvg = (f: Flow, W: number, isWorking: boolean): string => {
  // The title takes what it needs, up to 40% of the row; the bar takes the rest.
  const title = fitText(f.title, 13, Math.max(60, W * 0.4))
  const BAR_X = Math.round(16 + textWidth(title, 13) + 12)
  const BAR_W = Math.max(60, W - BAR_X - 46 - CRAB_W)
  const color = f.isFinished ? (goalNow?.stage === 'failed' ? RED : DONE) : ACCENT
  // A finished bar, and one that waits for the person, settle to a slow glow.
  const isCalm = f.isFinished || !!f.isWaiting
  const y0 = (H - BAR_H) / 2
  const fillW = Math.round(BAR_W * ratio(f))
  const runW = Math.round(BAR_W * (f.isFinished ? 1 : partOf(f, f.done + f.running)))
  const dots: string[] = []
  // Positions are worked out left to right; right to left mirrors each box
  // inside the bar (`bx`) and across the row (`rx`). Text is never mirrored.
  const rtl = isRtl()
  const bx = (x: number, w: number): number => (rtl ? BAR_W - x - w : x)
  const rx = (x: number, w: number): number => (rtl ? W - x - w : x)

  // Dithered fill: sparse at the start, dense toward the head.
  const cols = Math.floor(fillW / CELL)
  const rows = Math.floor(BAR_H / CELL)
  for (let c = 0; c < cols; c++) {
    const density = 0.35 + 0.6 * Math.pow(c / Math.max(1, cols), 1.2)
    for (let r = 0; r < rows; r++) {
      if (noise(c, r) < density) dots.push(`<rect class="t${Math.floor(noise(r, c) * 4)}" x="${bx(c * CELL + 1, 2)}" y="${r * CELL + 1}" width="2" height="2"/>`)
    }
  }
  // Handed to workers, not yet accepted: a faint second layer.
  const faint: string[] = []
  for (let c = cols; c < Math.floor(runW / CELL); c++) {
    for (let r = 0; r < rows; r++) {
      if (noise(c + 7, r + 3) < 0.2) faint.push(`<rect class="t${Math.floor(noise(r + 5, c) * 4)}" x="${bx(c * CELL + 1, 1.7)}" y="${r * CELL + 1}" width="1.7" height="1.7"/>`)
    }
  }

  const ticks: string[] = []
  const parts = partsOf(f)
  for (let i = 1; i < parts; i++) {
    const x = Math.round((BAR_W * i) / parts)
    if (x > fillW + 4) ticks.push(`<rect x="${bx(x, 1.5)}" y="${BAR_H / 2 - 4}" width="1.5" height="8" rx="0.75"/>`)
  }

  const text = label(f)
  const pillW = Math.round(18 + text.length * 6.6)
  const pillX = bx(Math.max(0, Math.min(BAR_W - pillW, fillW - pillW)), pillW)
  const percent = `${Math.round(ratio(f) * 100)}%`
  // `direction="rtl"` puts Hebrew words and numbers in reading order; `start` is then the right edge.
  const titleAt = rtl ? `x="${W - 16}" direction="rtl" text-anchor="start"` : 'x="16"'
  const percentAt = rtl ? `x="${CRAB_W + 6}" y="${H / 2 + 4.5}"` : `x="${W - CRAB_W - 6}" y="${H / 2 + 4.5}" text-anchor="end"`
  const crabW = CRAB_BOX * 0.8

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<style>
.t{fill:#1f1f1f}.m{fill:#8a8a8a}.k{fill:#e4e4e2}.tk{fill:#b4b4b0}
@media (prefers-color-scheme: dark){.t{fill:#ececec}.m{fill:#9a9a9a}.k{fill:#2c2c2c}.tk{fill:#5a5a5a}}
/* Pixels twinkle in four out-of-phase groups; a finished bar settles to a slow glow. */
.t0,.t1,.t2,.t3{animation:tw ${isCalm ? 3.2 : 2.2}s ease-in-out infinite}
.t1{animation-duration:${isCalm ? 3.8 : 2.8}s;animation-delay:-.7s}.t2{animation-duration:${isCalm ? 4.4 : 1.9}s;animation-delay:-1.3s}.t3{animation-duration:${isCalm ? 3.5 : 3.3}s;animation-delay:-.4s}
@keyframes tw{0%,100%{opacity:1}50%{opacity:${isCalm ? 0.8 : 0.3}}}
@media (prefers-reduced-motion: reduce){.t0,.t1,.t2,.t3{animation:none}}
</style>
<defs><clipPath id="c"><rect x="0" y="0" width="${BAR_W}" height="${BAR_H}" rx="${BAR_H / 2}"/></clipPath></defs>
<circle cx="${rtl ? W - 5 : 5}" cy="${H / 2}" r="4" fill="${color}"/>
<text class="t" ${titleAt} y="${H / 2 + 4.5}" font-family="${FONT}" font-size="13" font-weight="500">${xml(title)}</text>
<g transform="translate(${rx(BAR_X, BAR_W)},${y0})">
<rect class="k" width="${BAR_W}" height="${BAR_H}" rx="${BAR_H / 2}"/>
<g clip-path="url(#c)">
<g fill="${color}">${dots.join('')}</g>
<g fill="${color}" opacity="0.45">${faint.join('')}</g>
<g class="tk">${ticks.join('')}</g>
</g>
<rect x="${pillX}" width="${pillW}" height="${BAR_H}" rx="${BAR_H / 2}" fill="${color}"/>
<text x="${pillX + pillW / 2}" y="${BAR_H / 2 + 4}" text-anchor="middle"${rtl ? ' direction="rtl"' : ''} font-family="${FONT}" font-size="11" font-weight="600" fill="#ffffff">${xml(text)}</text>
</g>
<text class="m" ${percentAt} font-family="${FONT}" font-size="12.5" font-variant-numeric="tabular-nums">${percent}</text>
${CRAB_CSS}${crab(rx(W - CRAB_W + 1, crabW), 0, 'other', false, isWorking, 0.8, rtl)}
</svg>`
}

const barText = (f: Flow, width: number): string => {
  const filled = Math.round(width * ratio(f))
  return '█'.repeat(filled) + '░'.repeat(Math.max(0, width - filled))
}

// ---------------------------------------------------------------------------
// Agents panel: every subagent of the session, plus the tasks the flow planned.

const TIER_COLOR: Record<string, string> = {
  fable: '#7F77DD',
  heavy: '#D85A30',
  careful: '#BA7517',
  medium: '#378ADD',
  light: '#1D9E75',
  other: '#888780',
}

// What each savvy tier runs on, for planned tasks that have no run yet.
const colorOf = (tier: string): string => TIER_COLOR[tier] ?? '#888780'

const TIER_MODEL: Record<string, [model: string, effort: string]> = {
  fable: ['Fable', 'high'],
  heavy: ['Opus', 'xhigh'],
  careful: ['Opus', 'high'],
  medium: ['Opus', 'medium'],
  light: ['Opus', 'low'],
}

// "Opus · xhigh", with the effort word in the panel's language; '' for an unknown tier.
const tierModel = (tier: string): string => {
  const m = TIER_MODEL[tier]
  return m ? `${m[0]} · ${effortWord(m[1])}` : ''
}

// "Opus 5.5 · low" for a run, or just the model when no effort was seen.
const runModel = (a: AgentRun): string => (a.effort ? `${modelName(a.model)} · ${effortWord(a.effort)}` : modelName(a.model))

// USD per million tokens: input, output, cache read, cache write. The first row that
// matches a model id wins, so a release sits above its family.
// The engine reports tokens, not money, so the panel's cost is an estimate. It reports
// one cache-write count with no split by lifetime; writes are priced at the 1-hour
// rate (2x input), which is what Claude Code writes on a subscription.
type Price = [input: number, output: number, cacheRead: number, cacheWrite: number]

const PRICES: [RegExp, Price][] = [
  [/(fable|mythos)-5-1/, [10, 50, 0.25, 20]],
  [/fable|mythos/, [10, 50, 1, 20]],
  [/opus-5-5/, [4, 20, 0.2, 8]],
  [/opus/, [5, 25, 0.5, 10]],
  [/sonnet-5-5/, [2, 10, 0.1, 4]],
  [/sonnet-5/, [2, 10, 0.2, 4]],
  [/sonnet/, [3, 15, 0.3, 6]],
  [/haiku-5-5/, [0.1, 0.5, 0.01, 0.2]],
  [/haiku/, [1, 5, 0.1, 2]],
]

// Haiku 5.5 is priced by prompt length: a request whose prompt (input, cache reads and
// cache writes together) is over 100,000 tokens pays these prices instead.
const HAIKU_LONG_PROMPT = 100_000
const HAIKU_LONG: Price = [0.5, 2.5, 0.05, 1]

type Usage = {
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens: number
  cache_creation_input_tokens: number
}

const priceOf = (model: string, prompt: number): Price => {
  const id = model.toLowerCase()
  if (prompt > HAIKU_LONG_PROMPT && /haiku-5-5/.test(id)) return HAIKU_LONG
  return PRICES.find(([re]) => re.test(id))?.[1] ?? [4, 20, 0.2, 8]
}

// `isRequest` says the usage is one model request, which is what a prompt-length price
// is set by; a turn's sum is priced at the model's ordinary prices.
const costOf = (model: string, u: Usage, isRequest: boolean): number => {
  const prompt = isRequest ? (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) : 0
  const [i, o, r, w] = priceOf(model, prompt)
  return (
    ((u.input_tokens || 0) * i +
      (u.output_tokens || 0) * o +
      (u.cache_read_input_tokens || 0) * r +
      (u.cache_creation_input_tokens || 0) * w) /
    1e6
  )
}

// Haiku 4.5 and the Claude 3 models have a 200K window; the rest, Haiku 5.5 included, 1M.
const windowOf = (model: string): number => (/haiku-4|claude-3/i.test(model) ? 200_000 : 1_000_000)

// `savvy-careful`, or `savvy-flow:savvy-careful` when the agents ship in a plugin.
const tierOf = (type: string): string => {
  const bare = type.replace(/^[^:]*:/, '')
  const t = bare.replace(/^savvy-/, '').toLowerCase()
  return Object.hasOwn(TIER_COLOR, t) && bare.startsWith('savvy-') ? t : 'other'
}

const modelName = (id: string): string => {
  const m = /(fable|mythos|opus|sonnet|haiku)-(\d+)(?:-(\d{1,2})(?!\d))?/i.exec(id)
  const [, family = '', major = '', minor] = m ?? []
  if (!family) return id.replace(/^claude-/, '').replace(/\[.*\]$/, '') || '—'
  return `${family.charAt(0).toUpperCase()}${family.slice(1).toLowerCase()} ${major}${minor ? '.' + minor : ''}`
}

const norm = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

const fmtTokens = (n: number): string =>
  n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : `${Math.round(n)}`

const fmtCost = (usd: number): string => `$${usd < 10 ? usd.toFixed(2) : usd.toFixed(1)}`

const fmtTime = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

const elapsed = (a: AgentRun, at: number): number => (a.endedAt ?? Math.max(at, a.startedAt)) - a.startedAt

type Planned = PlannedTask & { n: number }

const plannedOf = (f: Flow | null, list: AgentRun[]): Planned[] => {
  if (!f || f.isFinished) return []
  const started = new Set(list.map(a => norm(a.description)))
  return (f.tasks ?? []).map((t, i) => ({ ...t, n: i + 1 })).filter(t => !started.has(norm(t.title)))
}

// What the helper chats add to the totals (see helperSum): their cost and tokens, and when each started and ended.
type HelperSum = { cost: number; tokens: number; spans: { start: number; end: number }[] }
const NO_HELPERS: HelperSum = { cost: 0, tokens: 0, spans: [] }

// Cost, tokens and time at the top: the subagents and, inside Le Fluff, the helper chats. The time runs from the
// first start to the last end. Without helper chats the totals are those of the subagents alone.
const totals = (list: AgentRun[], at: number, extra: HelperSum = NO_HELPERS) => {
  const cost = list.reduce((s, a) => s + a.costUsd, 0) + extra.cost
  const tokens = list.reduce((s, a) => s + a.tokens, 0) + extra.tokens
  const spans = [...list.map(a => ({ start: a.startedAt, end: a.endedAt ?? Math.max(at, a.startedAt) })), ...extra.spans]
  const start = Math.min(...spans.map(x => x.start))
  const end = Math.max(...spans.map(x => x.end))
  return { cost, tokens, time: spans.length ? end - start : 0 }
}

// --- desktop drawings: each row is one SVG, as the band above the prompt is.

// The pane's backdrop: a dotted grid as tall as the content laid over it; the
// row SVGs are transparent, so it shows through between their marks.
const GRID_STEP = 16
// A Text or Button row on the desktop is about 20px; the grid errs taller.
const LINE_H = 24
// The engine refuses an Svg taller than 4096px, so a long grid is stacked from
// tiles of at most this height; a multiple of GRID_STEP keeps the dots aligned.
const GRID_TILE = 4096
const gridTiles = (H: number) => Array.from({ length: Math.ceil(H / GRID_TILE) }, (_, i) => Math.min(GRID_TILE, H - i * GRID_TILE))
const gridSvg = (W: number, H: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<style>.d{fill:#d9d8d4}@media (prefers-color-scheme: dark){.d{fill:#3a3a38}}</style>
<defs><pattern id="g" width="${GRID_STEP}" height="${GRID_STEP}" patternUnits="userSpaceOnUse"><circle class="d" cx="${GRID_STEP / 2}" cy="${GRID_STEP / 2}" r="1"/></pattern></defs>
<rect width="${W}" height="${H}" fill="url(#g)"/>
</svg>`

const PANE_CSS = `<style>
.t{fill:#1f1f1f}.s{fill:#6b6b68}.m{fill:#9a9a96}.k{fill:#ecebe8}.ln{stroke:#e4e4e1}.tile{fill:#f4f3f0}
@media (prefers-color-scheme: dark){.t{fill:#ececec}.s{fill:#a8a8a4}.m{fill:#7d7d79}.k{fill:#2c2c2b}.ln{stroke:#333331}.tile{fill:#262625}}
.live{animation:p 1.6s ease-in-out infinite}@keyframes p{50%{opacity:.3}}
@media (prefers-reduced-motion: reduce){.live{animation:none}}
</style>`

// Pixel Clawd from DockCrab (Clawdy): a 24×18 crab on a 30×28 grid, one costume per tier.
// The body keeps the brand clay; the tier's color lives in the costume's accent.
const CLAY = '#D97757'
const INK = '#1F1E1D'

// `cls` puts a pixel in a named group: `bd` (the default) is the body and its
// costume, `la`/`lb` the leg pairs, anything else a prop with its own motion.
type Fill = (x: number, y: number, w: number, h: number, c: string, cls?: string) => void

const stamp = (f: Fill, x: number, y: number, rows: string[], map: Record<string, string>, cls?: string): void =>
  rows.forEach((row, dy) => [...row].forEach((ch, dx) => map[ch] && f(x + dx, y + dy, 1, 1, map[ch] ?? '', cls)))

// `armCls` lets a raised claw travel with the prop it holds.
const crabBody = (f: Fill, armFront = 0, armCls?: string): void => {
  f(7, 10, 16, 12, CLAY)
  f(3, 14, 4, 4, CLAY)
  f(23, 14 + armFront, 4, 4, CLAY, armCls)
  f(9, 12, 2, 2, INK)
  f(19, 12, 2, 2, INK)
  f(7, 22, 2, 4, CLAY, 'la')
  f(17, 22, 2, 4, CLAY, 'la')
  f(11, 22, 2, 4, CLAY, 'lb')
  f(21, 22, 2, 4, CLAY, 'lb')
}

// Pure CSS, run by the compositor: no redraws. Periods divide one second, so the
// once-a-second redraw of a running row restarts them in phase. Every crab walks;
// each costume adds its prop's own motion on top.
const CRAB_CSS = `<style>
.run .la{animation:st .5s steps(1) infinite}.run .lb{animation:st .5s steps(1) infinite -.25s}
.run .bd{animation:bob .5s steps(1) infinite -.125s}
.run g{transform-box:fill-box}
@keyframes st{50%{transform:translateY(-1px)}}@keyframes bob{50%{transform:translateY(1px)}}
.c-fable.run{animation:float 1s ease-in-out infinite}
.c-fable.run .la,.c-fable.run .lb,.c-fable.run .bd{animation:none}
.c-fable.run .ant{animation:blink 1s steps(1) infinite}
.c-fable.run .star{animation:blink .5s steps(1) infinite -.25s}
@keyframes float{50%{transform:translateY(-2px)}}@keyframes blink{50%{opacity:.15}}
.c-heavy.run .it{animation:scan 1s steps(1) infinite}
.c-heavy.run .gl{animation:blink 1s steps(1) infinite -.5s}
@keyframes scan{25%{transform:translate(-1px,1px)}50%{transform:translate(-2px,2px)}75%{transform:translate(-1px,1px)}}
.c-careful.run .it{transform-origin:100% 100%;animation:twist .5s ease-in-out infinite}
@keyframes twist{50%{transform:rotate(-35deg)}}
.c-medium.run .pan{transform-origin:0 50%;animation:tilt 1s ease-in-out infinite}
.c-medium.run .egg{animation:flip 1s ease-in-out infinite}
@keyframes tilt{20%,40%{transform:rotate(-12deg)}}@keyframes flip{30%{transform:translateY(-5px) scaleY(-1)}60%{transform:translateY(0)}}
.c-light.run .la{animation-duration:.25s}.c-light.run .lb{animation-duration:.25s;animation-delay:-.125s}
.c-light.run .flag{transform-origin:0 50%;animation:wave .25s steps(1) infinite}
@keyframes wave{50%{transform:skewY(-12deg) scaleX(.85)}}
.c-explore.run .it{transform-origin:50% 100%;animation:fence .5s ease-in-out infinite}
@keyframes fence{50%{transform:rotate(25deg)}}
@media (prefers-reduced-motion: reduce){.run,.run g{animation:none!important}}
</style>`

const COSTUMES: Record<string, (f: Fill, t: string) => void> = {
  // Fable: astronaut in a glass dome; floats instead of walking, the antenna and the star blink.
  fable: (f, t) => {
    crabBody(f)
    f(6, 7, 18, 1, '#E6E8EE'); f(5, 8, 1, 14, '#E6E8EE'); f(24, 8, 1, 14, '#E6E8EE'); f(6, 22, 18, 1, '#C9CCD2')
    f(6, 8, 18, 14, 'rgba(169,214,245,.32)'); f(8, 9, 2, 1, '#fff'); f(8, 10, 1, 2, '#fff')
    f(14, 4, 2, 3, '#C9CCD2'); f(14, 2, 2, 2, t, 'ant'); f(13, 18, 4, 2, t)
    f(27, 3, 1, 3, '#F5C542', 'star'); f(26, 4, 3, 1, '#F5C542', 'star')
  },
  // Heavy: detective with a deerstalker; the magnifier sweeps and glints.
  heavy: (f, t) => {
    crabBody(f, -4, 'it')
    stamp(f, 6, 3, ['......bbbbbb......', '....bbcbbcbbbb....', '...bbbbbbbbbbbb...', '..bcbbcbbcbbcbbb..', '.bbbbbbbbbbbbbbbb.', 'dddddddddddddddddd'], { b: '#7A4A26', c: '#A0703F', d: '#5A3519' })
    f(6, 9, 18, 1, t)
    stamp(f, 23, 1, ['.kkk.', 'k...k', 'k...k', 'k...k', '.kkk.'], { k: '#3A3A3C' }, 'it')
    f(24, 2, 3, 3, 'rgba(169,214,245,.7)', 'it'); f(25, 6, 1, 4, '#7A4A26', 'it'); f(24, 2, 1, 1, '#fff', 'gl')
  },
  // Careful: engineer in a hard hat; the wrench turns a bolt.
  careful: (f, t) => {
    crabBody(f)
    stamp(f, 6, 4, ['.....yyyyyyyy.....', '...yyyyyhhyyyyy...', '..yyyyyyhhyyyyyy..', '..yyyyyyhhyyyyyy..', '.yyyyyyyhhyyyyyyy.', 'dddddddddddddddddd'], { y: '#F5C542', h: '#FBE08A', d: '#C99A1E' })
    f(13, 5, 4, 2, t)
    stamp(f, 0, 10, ['.s.s', 'sss.', '.s..', '.s..'], { s: '#8E929A' }, 'it')
  },
  // Medium: chef, the toque traced from DockCrab's Sprites.chefHat; tosses the omelette.
  medium: (f, t) => {
    crabBody(f, -4, 'pan')
    stamp(f, 6, 0, ['........lll.......', '.......lllll......', '.wwwwgwwwwwwgwwwww', 'wwwwwwwwwwwwwwwwww', 'wwwwwwwwwwwwwwwwww', 'wwwwwgwwwwwggwwwww', '.wwwwgwwwwwggwwwww', '.dddbbbbbbbbbbbbb.', '.dddbbbbbbbbbbbbb.', '.dddbbbbbbbbbbbbb.'], { w: '#F4F3EE', l: '#F7F6F2', g: '#D2D1C8', b: t, d: '#B45F43' })
    f(22, 8, 7, 2, '#4A4A48', 'pan'); f(26, 10, 1, 1, '#4A4A48', 'pan'); f(24, 7, 3, 1, '#F5B731', 'egg')
  },
  // Light: racer in a helmet; runs at double pace, the checkered flag flutters.
  light: (f, t) => {
    crabBody(f, -4)
    stamp(f, 6, 5, ['....rrrrrrrrrr....', '..rrrrrrwwrrrrrr..', '.rrrrrrrwwrrrrrrr.', '.rrrrrrrwwrrrrrrr.', '.rrrrrrrwwrrrrrrr.', '.kkkkkkkkkkkkkkkkr'], { r: t, w: '#F8F6F1', k: INK })
    f(25, 1, 1, 9, '#8E929A')
    stamp(f, 26, 1, ['wkwk', 'kwkw', 'wkwk'], { w: '#F8F6F1', k: INK }, 'flag')
  },
  // Explore: pirate scouting the code; the cutlass fences.
  explore: f => {
    crabBody(f)
    stamp(f, 5, 3, ['.kk..............kk.', '.kkk....kkkk....kkk.', '..kkkkkkkwwkkkkkkk..', '..kkkkkkkkkkkkkkkk..', '.gggggggggggggggggg.'], { k: '#55514C', w: '#F8F6F1', g: '#F5C542' })
    f(7, 11, 11, 1, INK); f(18, 11, 4, 3, INK)
    f(27, 6, 1, 9, '#C9CCD2', 'it'); f(26, 15, 3, 1, '#7A4A26', 'it')
  },
  other: f => crabBody(f),
}

const costumeOf = (type: string): string => (type === 'Explore' ? 'explore' : tierOf(type))

const CRAB_SCALE = 1.1

// Body and props nest inside `bd` so a prop rides the bob and adds its own motion;
// legs stay outside it and step on their own. `mirror` flips the crab inside its
// own box (x .. x + CRAB_BOX * scale) so it faces left.
const crab = (x: number, y: number, costume: string, dim = false, isWalking = false, scale = CRAB_SCALE, mirror = false): string => {
  const groups = new Map<string, string[]>([['bd', []]])
  const f: Fill = (cx, cy, w, h, c, cls = 'bd') => {
    if (!groups.has(cls)) groups.set(cls, [])
    groups.get(cls)?.push(`<rect x="${cx}" y="${cy}" width="${w}" height="${h}" fill="${c}"/>`)
  }
  const draw = COSTUMES[costume] ?? ((g: Fill) => crabBody(g))
  draw(f, colorOf(costume))
  const group = (cls: string) => `<g class="${cls}">${(groups.get(cls) ?? []).join('')}</g>`
  const props = [...groups.keys()].filter(k => k !== 'bd' && k !== 'la' && k !== 'lb')
  const body = `<g class="bd">${(groups.get('bd') ?? []).join('')}${props.map(group).join('')}</g>`
  const place = mirror ? `translate(${x + CRAB_BOX * scale},${y}) scale(${-scale},${scale})` : `translate(${x},${y}) scale(${scale})`
  return `<g transform="${place}" opacity="${dim ? 0.45 : 1}" shape-rendering="crispEdges"><g class="c-${costume}${isWalking ? ' run' : ''}">${body}${group('la')}${group('lb')}</g></g>`
}

const statusMark = (x: number, y: number, status: string, color: string): string => {
  if (status === 'running') return `<circle class="live" cx="${x}" cy="${y}" r="3.5" fill="${color}"/>`
  if (status === 'done') return `<path d="M${x - 5} ${y}l3.5 3.5 6.5-7" fill="none" stroke="#3B9C5F" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`
  if (status === 'failed') return `<path d="M${x - 4} ${y - 4}l8 8M${x + 4} ${y - 4}l-8 8" stroke="#D0453F" stroke-width="1.8" stroke-linecap="round"/>`
  return `<circle cx="${x}" cy="${y}" r="5" fill="none" stroke="#9a9a96" stroke-width="1.4"/><path d="M${x} ${y - 2.5}v2.8l1.8 1.2" fill="none" stroke="#9a9a96" stroke-width="1.4" stroke-linecap="round"/>`
}

// Panel rows are laid out left to right; in Hebrew each box mirrors across the
// row (`mx`) and text hugs the mirrored side. `words` text may hold Hebrew and
// takes `direction="rtl"` (whose `start` is the right edge); numbers stay
// left to right so "≈$0.25" keeps its order.
const mx = (W: number, x: number, w = 0): number => (isRtl() ? W - x - w : x)

// Text that starts at x: left-aligned, or right-aligned at the mirrored x.
const startText = (W: number, x: number, y: number, words = true): string =>
  !isRtl()
    ? `x="${x}" y="${y}"`
    : `x="${W - x}" y="${y}"${words ? ' direction="rtl" text-anchor="start"' : ' text-anchor="end"'}`

// Text that ends at x: right-aligned, or left-aligned at the mirrored x.
const endText = (W: number, x: number, y: number, words = false): string =>
  !isRtl() ? `x="${x}" y="${y}" text-anchor="end"` : `x="${W - x}" y="${y}"${words ? ' direction="rtl" text-anchor="end"' : ''}`

const crabWidth = (scale: number): number => Math.round(CRAB_BOX * scale * 100) / 100

// A panel crab at x in a row of width W: on the mirrored side and facing left in Hebrew.
const rowCrab = (W: number, x: number, y: number, costume: string, dim = false, isWalking = false): string =>
  crab(mx(W, x, crabWidth(CRAB_SCALE)), y, costume, dim, isWalking, CRAB_SCALE, isRtl())

const svg = (W: number, H: number, body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${PANE_CSS}${CRAB_CSS}${body}</svg>`

// The pane's own title already says "Agents": the header names the flow, if any.
const headerSvg = (W: number, title: string, t: ReturnType<typeof totals>): string => {
  const s = tr()
  const gap = 6
  const tw = (W - gap * 2) / 3
  const top = title ? 28 : 0
  const tile = (i: number, k: string, v: string) =>
    `<rect class="tile" x="${mx(W, i * (tw + gap), tw)}" y="${top}" width="${tw}" height="40" rx="8"/>
<text class="s" ${startText(W, i * (tw + gap) + 9, top + 16)} font-family="${FONT}" font-size="11">${k}</text>
<text class="t" ${startText(W, i * (tw + gap) + 9, top + 33, false)} font-family="${FONT}" font-size="15" font-weight="600" font-variant-numeric="tabular-nums">${v}</text>`
  return svg(
    W,
    headerHeight(title),
    `${title ? `<text class="t" ${startText(W, 0, 15)} font-family="${FONT}" font-size="14" font-weight="600">${xml(fitText(title, 14, W))}</text>` : ''}
${tile(0, s.cost, '≈' + fmtCost(t.cost))}${tile(1, s.tokens, fmtTokens(t.tokens))}${tile(2, s.time, fmtTime(t.time))}`,
  )
}

const headerHeight = (title: string): number => (title ? 72 : 44)

// The task's own progress when the worker reports steps; a finished run is full.
const progressOf = (a: AgentRun): number | null => {
  if (a.status === 'done') return 1
  return null
}

const ctxOf = (a: AgentRun): number => (a.contextMax ? Math.min(100, Math.round((a.contextTokens / a.contextMax) * 100)) : 0)

const agentSvg = (W: number, a: AgentRun, at: number): string => {
  const s = tr()
  const tier = tierOf(a.type)
  const color = colorOf(tier)
  const ctx = ctxOf(a)
  const textW = W - 42 - 22
  const meta = [runModel(a)]
  if (a.round > 1) meta.push(`${s.round} ${a.round}`)
  if (a.status === 'failed') meta.push(s.failed)
  const barW = textW
  const progress = progressOf(a)
  const stats = `${s.ctx} ${ctx}% · ${fmtTokens(a.contextTokens)}  ≈${fmtCost(a.costUsd)}  ${fmtTime(elapsed(a, at))}`
  const steps = a.status === 'running' ? (a.stepNote ?? '') : ''
  const stepsW = Math.max(0, barW - textWidth(stats, 11) - 12)
  // Without reported steps the bar falls back to the context, drawn grey.
  const fillW = Math.round(barW * (progress ?? ctx / 100))
  return svg(
    W,
    66,
    `${rowCrab(W, 0, 14, costumeOf(a.type), false, a.status === 'running')}
<text class="t" ${startText(W, 42, 18)} font-family="${FONT}" font-size="13" font-weight="600">${xml(fitText(a.description || a.type, 13, textW))}</text>
<text ${startText(W, 42, 34)} font-family="${FONT}" font-size="11"><tspan fill="${color}">${xml(tier === 'other' ? a.type : tierWord(tier))}</tspan><tspan class="s">  ${xml(meta.join('  ·  '))}</tspan></text>
${steps && stepsW > 30 ? `<text class="t" ${startText(W, 42, 49)} font-family="${FONT}" font-size="11" font-variant-numeric="tabular-nums">${xml(fitText(steps, 11, stepsW))}</text>` : ''}
<text class="s" ${endText(W, 42 + barW, 49, true)} font-family="${FONT}" font-size="11" font-variant-numeric="tabular-nums">${stats}</text>
<rect class="k" x="${mx(W, 42, barW)}" y="55" width="${barW}" height="4" rx="2"/><rect${progress === null ? ' class="m"' : ''} x="${mx(W, 42, fillW)}" y="55" width="${fillW}" height="4" rx="2"${progress === null ? '' : ` fill="${color}"`}/>
${statusMark(mx(W, W - 8), 16, a.status, color)}
<line class="ln" x1="0" y1="65.5" x2="${W}" y2="65.5"/>`,
  )
}

const plannedSvg = (W: number, p: Planned): string => {
  const tier = p.tier in TIER_COLOR ? p.tier : 'other'
  const color = colorOf(tier)
  const textW = W - 42 - 22
  const meta = [tierModel(tier)]
  if (p.after.length) meta.push(`${tr().after} ${p.after.join(', ')}`)
  return svg(
    W,
    46,
    `${rowCrab(W, 0, 6, tier, true)}
<text class="s" ${startText(W, 42, 18)} font-family="${FONT}" font-size="13" font-weight="600">${xml(fitText(`${p.n}. ${p.title}`, 13, textW))}</text>
<text ${startText(W, 42, 34)} font-family="${FONT}" font-size="11"><tspan fill="${color}">${xml(tierWord(tier))}</tspan><tspan class="m">  ${xml(meta.filter(Boolean).join('  ·  '))}</tspan></text>
${statusMark(mx(W, W - 8), 16, 'planned', color)}
<line class="ln" x1="0" y1="45.5" x2="${W}" y2="45.5"/>`,
  )
}

// --- shell commands the chat runs in the background: one small card each.

const CMD_H = 46
const RED = '#D0453F'
const GREY = '#9a9a96'

const commandElapsed = (c: BgCommand, at: number): number => (c.endedAt ?? Math.max(at, c.startedAt)) - c.startedAt

// "Running", "Done", "Failed, exit code 1" or "Stopped", in the panel's language.
const commandState = (c: BgCommand): string => {
  const s = tr()
  // A Monitor watch says "Watching" while it runs, and "Time is up" when its time limit ended it.
  if (c.status === 'running') return c.kind === 'monitor' ? s.watching : s.cmdRunning
  if (c.status === 'done') return s.done
  if (c.status === 'stopped') return c.isTimeUp ? s.timeUp : s.cmdStopped
  return c.exitCode === undefined ? s.cmdFailedNoCode : `${s.cmdFailed} ${c.exitCode}`
}

const commandColor = (c: BgCommand): string => (c.status === 'failed' ? RED : c.status === 'done' ? DONE : c.status === 'stopped' ? GREY : ACCENT)

const commandTitle = (c: BgCommand): string => c.title || (c.kind === 'monitor' ? tr().watch : tr().command)

const commandAlt = (c: BgCommand, at: number): string => `${commandTitle(c)}: ${commandState(c)}, ${fmtTime(commandElapsed(c, at))}`

// How far a subagent's own commands sit in, under its card, with a thin line from the card above.
const SUB_INSET = 18

// A small terminal window on the left (">_"), the usual working mark while it runs, a check, a cross or a square at the end.
// A subagent's command is the same card, moved in by `inset`, with a thin line that joins it to the subagent's card.
const commandSvg = (W: number, c: BgCommand, at: number, inset = 0): string => {
  if (inset <= 0) return svg(W, CMD_H, commandBody(W, c, at))
  const x = isRtl() ? 0 : inset
  const line = mx(W, inset / 2)
  const hook = isRtl() ? -(inset / 2 - 3) : inset / 2 - 3
  return svg(
    W,
    CMD_H,
    `<path class="ln" d="M${line} 0V${CMD_H / 2}h${hook}" fill="none" stroke-width="1.4"/>
<g transform="translate(${x},0)">${commandBody(W - inset, c, at)}</g>`,
  )
}

const commandBody = (W: number, c: BgCommand, at: number): string => {
  const color = commandColor(c)
  const textW = W - 42 - 22
  // The window and the prompt are drawn in their own box, which Hebrew moves to the right edge; the prompt is not mirrored.
  const icon = `<g transform="translate(${mx(W, 3, 26)},9)" opacity="${c.status === 'stopped' ? 0.6 : 1}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect width="26" height="22" rx="4"/><path d="M7 7l5 4-5 4"/><path d="M14 16h6"/></g>`
  const mark =
    c.status === 'stopped'
      ? `<rect class="m" x="${mx(W, W - 12, 8)}" y="12" width="8" height="8" rx="1.5"/>`
      : statusMark(mx(W, W - 8), 16, c.status, color)
  return `${icon}
<text class="t" ${startText(W, 42, 18)} font-family="${FONT}" font-size="13" font-weight="600">${xml(fitText(commandTitle(c), 13, textW))}</text>
<text ${startText(W, 42, 34)} font-family="${FONT}" font-size="11"><tspan fill="${color}">${xml(commandState(c))}</tspan></text>
<text class="s" ${endText(W, W - 22, 34)} font-family="${FONT}" font-size="11" font-variant-numeric="tabular-nums">${fmtTime(commandElapsed(c, at))}</text>
${mark}
<line class="ln" x1="0" y1="${CMD_H - 0.5}" x2="${W}" y2="${CMD_H - 0.5}"/>`
}

// The commands of the panel: the main chat's own, and each subagent's, drawn under that subagent's card. A subagent's
// command whose subagent has no card is left out, as a subagent's commands were before they had cards of their own.
const commandsOf = (cmds: readonly BgCommand[]) => {
  const main = cmds.filter(c => !c.agentId)
  const of = (a: AgentRun): BgCommand[] => (a.agentId ? cmds.filter(c => c.agentId === a.agentId).reverse() : [])
  const subCount = (as: readonly AgentRun[]) => as.reduce((n, a) => n + of(a).length, 0)
  return {
    running: main.filter(c => c.status === 'running').reverse(),
    finished: main.filter(c => c.status !== 'running').reverse(),
    of,
    subCount,
  }
}

// How far a helper chat is, as the progress-desk of that chat wrote it (see writeProgress) and Le Fluff handed on.
type HelperProgress = {
  steps: { done: number; total: number; at: number; now: string } | null
  /** The helper's bar as it draws it, with the clock; null from a progress-desk older than it. */
  bar: { percent: number; now: string; label: string } | null
  activity: string
  contextPct: number
  tokens: number
  costUsd: number
  started: number
  updated: number
}

// A helper chat that Le Fluff opened for this chat (see readHelpers): one card each, in the panel beside the chat.
type HelperChat = {
  id: string
  name: string
  ai: string
  model: string
  effort: string
  state: 'working' | 'waiting' | 'stopped'
  task: string
  // Only a Claude helper has a progress-desk of its own; without it the card has no progress.
  progress: HelperProgress | null
}

const CHATGPT = '#10A37F'

// "Sonnet 5.5 · high", as Le Fluff names the model, else from its exact name; '' while neither is known.
const helperModel = (h: HelperChat): string => (h.model ? (h.effort ? `${h.model} · ${effortWord(h.effort)}` : h.model) : '')

const helperState = (h: HelperChat): string => {
  const s = tr()
  return h.state === 'working' ? s.helperWorking : h.state === 'waiting' ? s.helperWaits : s.helperStopped
}

// "Step 2 of 5: Write the test", or "All steps done (5/5)"; '' without a list.
const stepLine = (p: HelperProgress): string => {
  const s = tr()
  const steps = p.steps
  // A turn without a list: "Working: fix the menu", or "Done: …" once its answer is done.
  if (!steps) return p.bar ? `${p.bar.label}: ${p.bar.now}` : ''
  if (steps.done >= steps.total) return `${s.allStepsDone} (${steps.total}/${steps.total})`
  return `${s.step} ${steps.at} ${s.of} ${steps.total}${steps.now ? `: ${steps.now}` : ''}`
}

const helperAlt = (h: HelperChat): string => {
  const line = h.progress ? stepLine(h.progress) : ''
  return [h.name, [helperModel(h), helperState(h), line].filter(Boolean).join(', ')].join(': ')
}

// A card is as tall as a subagent's, with a line more for what the helper does right now.
const HELPER_H = 58
const HELPER_PROGRESS_H = 78
const helperHeight = (h: HelperChat): number => (h.progress ? HELPER_PROGRESS_H : HELPER_H)

const helperSvg = (W: number, h: HelperChat, at: number): string => {
  const s = tr()
  const isWorking = h.state === 'working'
  const textW = W - 42 - 22
  const color = h.ai === 'chatgpt' ? CHATGPT : ACCENT
  const meta = [helperModel(h), helperState(h)].filter(Boolean).join('  ·  ')
  // A Claude helper is the plain crab, walking while its AI works; a ChatGPT helper is a round mark.
  const icon =
    h.ai === 'chatgpt'
      ? `<circle cx="${mx(W, 16)}" cy="29" r="12" fill="${CHATGPT}" opacity="${h.state === 'stopped' ? 0.45 : 1}"/>`
      : rowCrab(W, 0, 14, 'other', h.state === 'stopped', isWorking)
  const mark =
    h.state === 'working'
      ? statusMark(mx(W, W - 8), 16, 'running', color)
      : h.state === 'waiting'
        ? `<circle cx="${mx(W, W - 8)}" cy="16" r="4.5" fill="none" stroke="${color}" stroke-width="1.6"/>`
        : `<rect class="m" x="${mx(W, W - 12, 8)}" y="12" width="8" height="8" rx="1.5"/>`
  const head = `${icon}
<text class="t" ${startText(W, 42, 18)} font-family="${FONT}" font-size="13" font-weight="600">${xml(fitText(h.name, 13, textW))}</text>
<text ${startText(W, 42, 34)} font-family="${FONT}" font-size="11"><tspan fill="${color}">${xml(s.helperChat)}</tspan><tspan class="s">  ${xml(meta)}</tspan></text>`
  const p = h.progress
  if (!p) {
    return svg(
      W,
      HELPER_H,
      `${head}
${h.task ? `<text class="s" ${startText(W, 42, 49)} font-family="${FONT}" font-size="11">${xml(fitText(h.task, 11, textW))}</text>` : ''}
${mark}
<line class="ln" x1="0" y1="${HELPER_H - 0.5}" x2="${W}" y2="${HELPER_H - 0.5}"/>`,
    )
  }
  // As a subagent's card: the step and the numbers on one line, what it does now under it, and the bar.
  // While its AI waits or has stopped, the clock stands at the last news of the chat.
  const stats = `${s.ctx} ${p.contextPct}% · ${fmtTokens(p.tokens)}  ≈${fmtCost(p.costUsd)}  ${fmtTime((isWorking ? at : p.updated) - p.started)}`
  const step = stepLine(p)
  const stepW = Math.max(0, textW - textWidth(stats, 11) - 12)
  const first = step || h.task
  // The helper's own bar, which moves with its clock; from an older progress-desk its steps; without either the
  // bar falls back to the context, drawn grey.
  const ratioDone = p.bar ? p.bar.percent / 100 : p.steps && p.steps.total > 0 ? Math.min(1, p.steps.done / p.steps.total) : null
  const fillW = Math.round(textW * (ratioDone ?? p.contextPct / 100))
  return svg(
    W,
    HELPER_PROGRESS_H,
    `${head}
${first && stepW > 30 ? `<text class="${step ? 't' : 's'}" ${startText(W, 42, 49)} font-family="${FONT}" font-size="11" font-variant-numeric="tabular-nums">${xml(fitText(first, 11, stepW))}</text>` : ''}
<text class="s" ${endText(W, 42 + textW, 49, true)} font-family="${FONT}" font-size="11" font-variant-numeric="tabular-nums">${stats}</text>
${isWorking && p.activity ? `<text class="s" ${startText(W, 42, 63)} font-family="${FONT}" font-size="11">${xml(fitText(p.activity, 11, textW))}</text>` : ''}
<rect class="k" x="${mx(W, 42, textW)}" y="70" width="${textW}" height="4" rx="2"/><rect${ratioDone === null ? ' class="m"' : ''} x="${mx(W, 42, fillW)}" y="70" width="${fillW}" height="4" rx="2"${ratioDone === null ? '' : ` fill="${color}"`}/>
${mark}
<line class="ln" x1="0" y1="${HELPER_PROGRESS_H - 0.5}" x2="${W}" y2="${HELPER_PROGRESS_H - 0.5}"/>`,
  )
}

const compactSvg = (W: number, list: AgentRun[], planned: Planned[], t: ReturnType<typeof totals>): string => {
  const icons = [
    ...list.filter(a => a.status === 'running').map(a => ({ k: costumeOf(a.type), c: colorOf(tierOf(a.type)), s: 'running', dim: false })),
    ...list.filter(a => a.status !== 'running').map(a => ({ k: costumeOf(a.type), c: colorOf(tierOf(a.type)), s: a.status, dim: false })),
    ...planned.map(p => ({ k: p.tier in TIER_COLOR ? p.tier : 'other', c: colorOf(p.tier), s: 'planned', dim: true })),
  ]
  const fit = Math.max(1, Math.floor((W - 150) / 36))
  const shown = icons.slice(0, fit)
  const more = icons.length - shown.length
  const body = shown
    .map((ic, i) => rowCrab(W, i * 36, 0, ic.k, ic.dim, ic.s === 'running') + (ic.s === 'running' ? `<circle class="live" cx="${mx(W, i * 36 + 32)}" cy="4" r="3" fill="${ic.c}"/>` : ''))
    .join('')
  const x = shown.length * 36 + (more ? 4 : 0)
  return svg(
    W,
    32,
    `${body}${more ? `<text class="s" ${startText(W, x, 21, false)} font-family="${FONT}" font-size="12">+${more}</text>` : ''}
<text class="s" ${endText(W, W, 21)} font-family="${FONT}" font-size="12" font-variant-numeric="tabular-nums">≈${fmtCost(t.cost)} · ${fmtTokens(t.tokens)} · ${fmtTime(t.time)}</text>`,
  )
}

// --- terminal drawing: the same rows in text.

const ctxBar = (pct: number, width: number): string => {
  const filled = Math.round((width * pct) / 100)
  return '█'.repeat(filled) + '░'.repeat(Math.max(0, width - filled))
}

const STATUS_GLYPH: Record<string, string> = { running: '●', done: '✓', failed: '✗', planned: '◷' }

// Opens the agents pane, or closes it when it is up; true when it ends up open.
async function togglePane($: EngineInterface): Promise<boolean> {
  if (leFluff) {
    const isShown = (await read($, shownInLeFluff)) > 0
    await showInLeFluff($, !isShown)
    return !isShown
  }
  const isOpen = (await $.ui.panes()).some(p => p.id === PANE)
  if (isOpen) {
    await $.ui.close({ id: PANE })
    return false
  }
  const at = await $.clock.now()
  await update($, now, () => at)
  await $.ui.open({ id: PANE, title: tr().pane })
  return true
}

// The Agents panel closes by itself once nothing in it runs any more: no subagent, no background command or watch,
// and no helper chat that works or waits for the person. Only a panel that showed something running closes so; one the
// person opened to look at what finished stays. It waits a little first (the setting closeAfter, 15 seconds), as a
// subagent's report often starts the next one a moment later. Closed so, it opens again by itself with the next
// subagent, command or helper chat. Kept in module scope: a reload only starts the wait again.
let panelWasBusy = false
let panelQuietSince = 0

const isPanelOpen = async ($: EngineInterface): Promise<boolean> => {
  if (leFluff) return (await read($, shownInLeFluff)) > 0
  try {
    return (await $.ui.panes()).some(p => p.id === PANE)
  } catch {
    return false
  }
}

async function closeWhenQuiet($: EngineInterface, afterMs: number): Promise<void> {
  if (afterMs <= 0) return
  const list = await read($, agents)
  const cmds = await read($, commands)
  const isBusy =
    list.some(a => a.status === 'running') ||
    cmds.some(c => c.status === 'running') ||
    helpers.some(h => h.state === 'working' || h.state === 'waiting')
  if (isBusy) {
    if (!panelWasBusy) panelWasBusy = await isPanelOpen($)
    panelQuietSince = 0
    return
  }
  if (!panelWasBusy) return
  // Closed by the person meanwhile: nothing to close, and a panel they open again stays.
  if (!(await isPanelOpen($))) {
    panelWasBusy = false
    panelQuietSince = 0
    return
  }
  const at = await $.clock.now()
  if (!panelQuietSince) panelQuietSince = at
  if (at - panelQuietSince < afterMs) return
  panelWasBusy = false
  panelQuietSince = 0
  // The next subagent, command or helper chat opens it again.
  await update($, panel, prev => ({ ...prev, autoOpenedFor: '' }))
  if (leFluff) await showInLeFluff($, false)
  else await $.ui.close({ id: PANE })
}

/** The setting closeAfter, in ms: 15 seconds unless set; 0 keeps the panel open. */
const closeAfterOf = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(3600, value)) * 1000 : 15_000

async function autoOpen($: EngineInterface, key: string): Promise<void> {
  const p = await read($, panel)
  if (p.autoOpenedFor === key) return
  await update($, panel, prev => ({ ...prev, autoOpenedFor: key }))
  if (leFluff) {
    // A panel that is shown already keeps its number, so Le Fluff does not bring back one that was hidden there.
    if (!(await read($, shownInLeFluff))) await showInLeFluff($, true)
    return
  }
  void $.ui.open({ id: PANE, title: tr().pane })
}

// ---------------------------------------------------------------------------
// Le Fluff: a chat inside Le Fluff is a terminal, which cannot draw the bar's drawing.
// Le Fluff names a folder in LEFLUFF_BAND and shows the drawings it finds there under the chat.
// So there this mod writes the desktop's row into that folder, and draws no row in the terminal.
//
// The Agents panel goes the same way, and Le Fluff shows it beside the chat. `/desk` and the opening when a subagent starts do not open a
// pane there, because the terminal would draw the panel as text as well. They mark the panel as
// shown (shownInLeFluff), and the drawings the desktop gets are handed over beside the bar.

// Module scope is fine here: session.start sets these again on every (re)load.
let leFluff: string | undefined
// True when Le Fluff draws the buttons this mod hands over and tells it the clicks (LEFLUFF_BAND_BUTTONS).
// An older Le Fluff shows only the drawings, so there the finished bar still goes away by itself.
let hasButtons = false
// The band's width in terminal columns, as the terminal last drew it.
let columns = 100
// Le Fluff writes how wide a row of its band is into this file, its buttons included. The band also runs
// under the Agents panel beside the terminal, so it is wider than the terminal while the panel is open.
const BAND_WIDTH = 'band-width.json'
// The room the count of agents and ✕ take after the drawing in Le Fluff, with their gaps.
const BUTTONS_ROOM = 96
let handed = ''
// The number of the last opening, so the next one always gets a higher number.
let lastShown = 0

// Le Fluff is always dark, whatever the system is set to.
const alwaysDark = (source: string): string => source.replaceAll('@media (prefers-color-scheme: dark)', '@media all')

// The panel beside a chat in Le Fluff: about as wide as the desktop's pane at its usual size.
const SIDE_W = 440
// Le Fluff reads at most 200 rows and 2 MB from a mod, and a crab in costume is up to about 9 KB.
// So the panel stops at 120 rows, and the rows at its end are left out.
const SIDE_ROWS = 120

// A drawing with `press` is a button itself in Le Fluff: the card of a helper chat, whose click Le Fluff answers.
type SideRow = { svg: string; width: number; height: number; alt: string; press?: string } | { text: string } | { button: LeFluffButton }

// Opens the panel in Le Fluff, or closes it. Each opening gets its own number, and Le Fluff shows
// a panel again that was hidden there once the number changes.
async function showInLeFluff($: EngineInterface, isShown: boolean): Promise<void> {
  const at = await $.clock.now()
  await update($, now, () => at)
  if (isShown) lastShown = Math.max(at, lastShown + 1)
  await update($, shownInLeFluff, () => (isShown ? lastShown : 0))
  await handOver($)
}

// A button Le Fluff draws for this mod. A click comes back through PRESSES (see readPresses).
type LeFluffButton = { id: 'agents' | 'dismiss' | 'compact' | 'done' | 'close-agents'; label: string }

// The panel as the desktop draws it, with the desktop's buttons: Collapse or Expand in its title
// line, and the Finished head that folds the finished agents away. Its ✕ only closes it, so a ✕
// pressed while Le Fluff still shows a panel that is closed here never opens it again.
async function sideOf(
  $: EngineInterface,
): Promise<{ title: string; shown: number; rows: SideRow[]; buttons: LeFluffButton[]; close: 'close-agents' } | null> {
  const shown = await read($, shownInLeFluff)
  if (!shown) return null
  const s = tr()
  const list = await read($, agents)
  const f = await read($, flow)
  const p: Panel = await read($, panel)
  const at = Math.max(await read($, now), ...list.map(a => a.startedAt), 0)
  const running = list.filter(a => a.status === 'running').reverse()
  const finished = list.filter(a => a.status !== 'running').reverse()
  const cmds = await read($, commands)
  const byWho = commandsOf(cmds)
  const runningCmds = byWho.running
  const finishedCmds = byWho.finished
  const cmdAt = Math.max(at, ...cmds.map(c => c.startedAt))
  const planned = plannedOf(f, list)
  const t = totals(list, at, await helperTotals($))
  const title = f && !f.isFinished ? f.title : ''
  // A subagent's own commands, each under its card, moved in.
  const subCmds = (a: AgentRun): SideRow[] =>
    byWho.of(a).map(c => ({ svg: alwaysDark(commandSvg(SIDE_W, c, cmdAt, SUB_INSET)), width: SIDE_W, height: CMD_H, alt: commandAlt(c, cmdAt) }))
  const summary = `≈${fmtCost(t.cost)}, ${fmtTokens(t.tokens)} ${s.tokensWord}, ${fmtTime(t.time)}`
  const drawing = (source: string, height: number, alt: string): SideRow => ({ svg: alwaysDark(source), width: SIDE_W, height, alt })
  const side = (rows: SideRow[]) => ({
    title: s.pane,
    shown,
    rows: rows.slice(0, SIDE_ROWS),
    buttons: [{ id: 'compact', label: p.isCompact ? s.expand : s.collapse }] as LeFluffButton[],
    close: 'close-agents' as const,
  })

  if (p.isCompact) return side([drawing(compactSvg(SIDE_W, list, planned, t), 32, `${list.length} ${s.agentsCount}, ${summary}`)])
  const rows: SideRow[] = [drawing(headerSvg(SIDE_W, title, t), headerHeight(title), title ? `${title}: ${summary}` : summary)]
  // A click on a helper's card brings that chat to the front in Le Fluff. Le Fluff hears it itself.
  if (helpers.length > 0) rows.push({ text: `${s.helpers} · ${helpers.length}` })
  // The clock of a working helper runs on to now; the others stand at their last news.
  const clockNow = helpers.some(h => h.progress && h.state === 'working') ? await $.clock.now() : 0
  for (const h of helpers) {
    rows.push({ ...drawing(helperSvg(SIDE_W, h, clockNow), helperHeight(h), helperAlt(h)), ...(hasButtons ? { press: `lefluff-chat:${h.id}` } : {}) })
  }
  if (list.length === 0 && planned.length === 0) rows.push({ text: s.empty })
  if (running.length > 0) rows.push({ text: `${s.running} · ${running.length}` })
  for (const a of running) rows.push(drawing(agentSvg(SIDE_W, a, at), 66, `${a.description}: ${modelName(a.model)}, ${s.isRunning}`), ...subCmds(a))
  // Shell commands that run in the background: running ones under their own head, finished ones under the Finished head with the subagents.
  if (runningCmds.length > 0) rows.push({ text: `${s.commands} · ${runningCmds.length}` })
  for (const c of runningCmds) rows.push(drawing(commandSvg(SIDE_W, c, cmdAt), CMD_H, commandAlt(c, cmdAt)))
  const finishedCount = finished.length + finishedCmds.length
  if (finishedCount > 0) rows.push({ button: { id: 'done', label: `${p.isDoneCollapsed ? (isRtl() ? '◂' : '▸') : '▾'} ${s.finished} · ${finishedCount}` } })
  if (!p.isDoneCollapsed) {
    for (const a of finished) rows.push(drawing(agentSvg(SIDE_W, a, at), 66, `${a.description}: ${modelName(a.model)}, ${s.isFinished}`), ...subCmds(a))
    for (const c of finishedCmds) rows.push(drawing(commandSvg(SIDE_W, c, cmdAt), CMD_H, commandAlt(c, cmdAt)))
  }
  if (planned.length > 0) rows.push({ text: `${s.planned} · ${planned.length}` })
  for (const pl of planned) rows.push(drawing(plannedSvg(SIDE_W, pl), 46, `${pl.n}. ${pl.title}: ${s.isPlanned}`))
  return side(rows)
}

// Le Fluff notes each click on one of this mod's buttons in this file, as { presses: [{ n, id }] }:
// the newest clicks, each with a higher number. Each number is answered once.
const PRESSES = 'presses/progress-desk.json'
let pressSeen = 0
// One look at a time: a look that is still answering clicks must not meet the next one.
let isReading = false
let pressTimer: { cancel: () => void } | null = null

async function pressesOf($: EngineInterface): Promise<{ n: number; id: string }[]> {
  if (!leFluff) return []
  try {
    const saved = JSON.parse(await $.fs.read(`${leFluff}/${PRESSES}`)) as { presses?: unknown }
    if (!Array.isArray(saved.presses)) return []
    return saved.presses.filter((press): press is { n: number; id: string } => Number.isInteger(press?.n) && typeof press?.id === 'string')
  } catch {
    // No click yet, or Le Fluff is writing it right now: the next look reads it.
    return []
  }
}

// Le Fluff writes the helper chats this chat opened into this file, whole, whenever one starts, closes,
// or its AI starts or stops working or its progress changes: { helpers: [{ id, name, ai, model, label, effort, state, task,
// progress? }] }. `progress` is what that Claude helper's own progress-desk wrote into its progress.json (see writeProgress).
// Outside Le Fluff, or in a Le Fluff that writes none, the list stays empty.
const HELPERS = 'helpers.json'
const MAX_HELPERS = 20
let helpers: HelperChat[] = []

// The last numbers of each Claude helper chat this chat saw (by id), for the totals at the top of the panel. helpers.json
// drops a helper that was closed, but what it cost still counts, so this stays for as long as the chat's session runs.
// A ChatGPT helper, or one that never sent progress, is not in it: it adds nothing.
type HelperSeen = { tokens: number; costUsd: number; started: number; updated: number; working: boolean }
const seenHelpers = new Map<string, HelperSeen>()
const MAX_SEEN = 500

// The helpers that are in this look's helpers.json keep their numbers; the others are closed and stand at their last news.
// A number never goes down: a helper that continues in a new session starts its own count again.
function noteHelpers(): void {
  for (const seen of seenHelpers.values()) seen.working = false
  for (const h of helpers) {
    const p = h.progress
    if (!p) continue
    const before = seenHelpers.get(h.id)
    if (!before && seenHelpers.size >= MAX_SEEN) continue
    seenHelpers.set(h.id, {
      tokens: Math.max(before?.tokens ?? 0, p.tokens),
      costUsd: Math.max(before?.costUsd ?? 0, p.costUsd),
      started: before && before.started > 0 && (p.started <= 0 || before.started < p.started) ? before.started : p.started,
      updated: Math.max(before?.updated ?? 0, p.updated),
      working: h.state === 'working',
    })
  }
}

// What the helper chats add to the totals. A helper whose AI works ends at `clockNow`, as its card's clock does;
// a waiting, stopped or closed one ends at its last news. A helper without a start adds no time.
const helperSum = (clockNow: number): HelperSum => {
  const sum: HelperSum = { cost: 0, tokens: 0, spans: [] }
  for (const h of seenHelpers.values()) {
    sum.cost += h.costUsd
    sum.tokens += h.tokens
    if (h.started > 0) sum.spans.push({ start: h.started, end: Math.max(h.started, h.working ? clockNow : h.updated) })
  }
  return sum
}

const words = (v: unknown, max: number): string => clip(oneLine(v), max)

// A number in range, else 0.
const within = (v: unknown, max: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : 0)

// The progress Le Fluff handed on for a Claude helper, or null when there is none or it is not one this card can show.
const progressOfHelper = (v: unknown): HelperProgress | null => {
  if (!v || typeof v !== 'object') return null
  const p = v as Record<string, unknown>
  const raw = p.steps && typeof p.steps === 'object' ? (p.steps as Record<string, unknown>) : null
  const total = Math.round(within(raw?.total, MAX_TASKS))
  const done = Math.min(total, Math.round(within(raw?.done, MAX_TASKS)))
  const steps = raw && total > 0 ? { done, total, at: Math.max(1, Math.min(total, Math.round(within(raw.at, MAX_TASKS)) || done + 1)), now: words(raw.now, MAX_TITLE) } : null
  const started = within(p.started, 8.64e15)
  const rawBar = p.bar && typeof p.bar === 'object' ? (p.bar as Record<string, unknown>) : null
  const bar = rawBar ? { percent: Math.round(within(rawBar.percent, 100)), now: words(rawBar.now, MAX_TITLE), label: words(rawBar.label, 40) } : null
  return {
    steps,
    bar,
    activity: words(p.activity, 120),
    contextPct: Math.round(within(p.contextPct, 100)),
    tokens: Math.round(within(p.tokens, 1e12)),
    costUsd: within(p.costUsd, 1e6),
    started,
    updated: Math.max(started, within(p.updated, 8.64e15)),
  }
}

const helperOf = (v: unknown): HelperChat | null => {
  if (!v || typeof v !== 'object') return null
  const h = v as Record<string, unknown>
  if (typeof h.id !== 'string' || !/^[\w-]{1,64}$/.test(h.id)) return null
  const name = words(h.name, 80)
  if (!name) return null
  const state = h.state === 'working' || h.state === 'waiting' ? h.state : 'stopped'
  const exact = words(h.model, 80)
  const ai = h.ai === 'chatgpt' ? 'chatgpt' : 'claude'
  return {
    id: h.id,
    name,
    ai,
    model: words(h.label, 60) || (exact ? modelName(exact) : ''),
    effort: words(h.effort, 20),
    state,
    task: words(h.task, 200),
    // A ChatGPT helper has no mod, so its card stays as it was.
    progress: ai === 'claude' ? progressOfHelper(h.progress) : null,
  }
}

// What this chat reports about itself, for the chat that opened it (if it is a helper): progress.json in its own band
// folder, which Le Fluff reads and hands on in the opener's helpers.json. Only inside Le Fluff, and only when it changed.
// { steps: { done, total, at, now } | null, activity, contextPct, tokens, costUsd, started, updated }:
// `steps` is this chat's own to-do list (the bar), `at` the number of the step it is on, `activity` what it does now
// (as a subagent's card says it), the numbers are as a subagent's, `started` is when this session began and `updated`
// when the file last changed.
const PROGRESS = 'progress.json'
// What the main chat's own steps added up to. The same counts a subagent gets, from the same requests.
const me = { started: 0, tokens: 0, costUsd: 0, contextTokens: 0, contextMax: 0, activity: '' }
let progressHanded = ''

async function writeProgress($: EngineInterface): Promise<void> {
  if (!leFluff) return
  await readGoal($)
  const f = await read($, flow)
  const list = await read($, plan)
  const shown = list.findIndex(step => step.status === 'in_progress')
  const next = shown >= 0 ? shown : list.findIndex(step => step.status === 'pending')
  const drawn = f && moving(f, workedAt(await $.clock.now()))
  const body = {
    steps: f && !f.isRow ? { done: f.done, total: f.total, at: (next >= 0 ? next : list.length - 1) + 1, now: f.title } : null,
    // The bar as the row above the prompt draws it, with the clock: its percent, its words and its label. Le Fluff
    // hands it to the card of this chat in the chat that opened it, and to the page for the phone.
    bar: drawn ? { percent: Math.round(ratio(drawn) * 100), now: drawn.title, label: label(drawn) } : null,
    activity: me.activity,
    contextPct: me.contextMax ? Math.min(100, Math.round((me.contextTokens / me.contextMax) * 100)) : 0,
    tokens: Math.round(me.tokens),
    // To the cent, so a small request does not write the file again.
    costUsd: Math.round(me.costUsd * 100) / 100,
    started: me.started,
  }
  const text = JSON.stringify(body)
  if (text === progressHanded) return
  progressHanded = text
  try {
    await $.fs.write(`${leFluff}/${PROGRESS}`, JSON.stringify({ ...body, updated: await $.clock.now() }))
  } catch {
    // Written again at the next look.
    progressHanded = ''
  }
}

// The helper chats' part of the totals, now. Nothing without a helper chat, so the totals are the subagents' alone.
async function helperTotals($: EngineInterface): Promise<HelperSum> {
  if (seenHelpers.size === 0) return NO_HELPERS
  try {
    return helperSum(await $.clock.now())
  } catch {
    return NO_HELPERS
  }
}

// The totals must never break a look at the helper chats.
function noteHelpersSafely(): void {
  try {
    noteHelpers()
  } catch {
    // The totals stay as they were.
  }
}

// True when the first helper chat appeared with this look.
async function readHelpers($: EngineInterface): Promise<boolean> {
  if (!leFluff) return false
  let text: string
  try {
    text = await $.fs.read(`${leFluff}/${HELPERS}`)
  } catch {
    // No file: no helper chat. What the closed ones cost still counts.
    helpers = []
    noteHelpersSafely()
    return false
  }
  let saved: { helpers?: unknown }
  try {
    saved = JSON.parse(text) as { helpers?: unknown }
  } catch {
    // Le Fluff writes it whole, so this is rare: the list stays as it was until the next look.
    return false
  }
  const had = helpers.length
  helpers = Array.isArray(saved?.helpers) ? saved.helpers.slice(0, MAX_HELPERS).map(helperOf).filter((h): h is HelperChat => !!h) : []
  noteHelpersSafely()
  return had === 0 && helpers.length > 0
}

async function readPresses($: EngineInterface): Promise<void> {
  if (isReading) return
  isReading = true
  try {
    await answerPresses($)
  } finally {
    isReading = false
  }
}

async function answerPresses($: EngineInterface): Promise<void> {
  const fresh = (await pressesOf($)).filter(press => press.n > pressSeen).sort((a, b) => a.n - b.n)
  if (fresh.length === 0) return
  pressSeen = fresh[fresh.length - 1]!.n
  for (const press of fresh) {
    if (press.id === 'agents') await togglePane($)
    else if (press.id === 'close-agents') {
      if (await read($, shownInLeFluff)) await showInLeFluff($, false)
    }
    else if (press.id === 'compact') await update($, panel, prev => ({ ...prev, isCompact: !prev.isCompact }))
    else if (press.id === 'done') await update($, panel, prev => ({ ...prev, isDoneCollapsed: !prev.isDoneCollapsed }))
    else if (press.id === 'dismiss') {
      holdTimer?.cancel()
      holdTimer = null
      await update($, flow, () => null)
    }
  }
  await handOver($)
}

/**
 * How wide the row is drawn in Le Fluff: as wide as its band, less the room for the buttons. A Le Fluff
 * that does not say how wide the band is gets the width of the terminal, as before.
 */
async function rowWidth($: EngineInterface): Promise<number> {
  try {
    const saved = JSON.parse(await $.fs.read(`${leFluff}/${BAND_WIDTH}`)) as { width?: unknown } | null
    const width = saved?.width
    if (typeof width === 'number' && Number.isFinite(width)) return Math.max(180, Math.min(4096 - BUTTONS_ROOM, Math.round(width) - BUTTONS_ROOM))
  } catch {
    // Not written yet, or an older Le Fluff.
  }
  // About 8.2 CSS px per column of Le Fluff's terminal; the count of agents stands after the drawing.
  return Math.max(180, Math.min(1600, Math.round(columns * 8.2) - 48))
}

async function handOver($: EngineInterface): Promise<void> {
  if (!leFluff) return
  await readGoal($)
  const stored = await read($, flow)
  const f = stored && moving(stored, workedAt(await $.clock.now()))
  const rows: { svg: string; width: number; height: number; alt: string; tail: string; buttons: LeFluffButton[] }[] = []
  if (f !== null) {
    const list = await read($, agents)
    const crew = list.length + plannedOf(f, list).length
    const isWorking = list.some(a => a.status === 'running') || isBusyFlow(f)
    const W = await rowWidth($)
    rows.push({
      svg: alwaysDark(rowSvg(f, W, isWorking)),
      width: W,
      height: H,
      alt: `${f.title}: ${label(f)}, ${Math.round(ratio(f) * 100)}%`,
      // For a Le Fluff that does not draw buttons yet.
      tail: `×${crew}`,
      // As in the desktop: the count opens or closes the Agents panel, and ✕ takes the bar away.
      buttons: [
        { id: 'agents', label: `×${crew}` },
        { id: 'dismiss', label: '✕' },
      ],
    })
  }
  // Rows with a lower order stand higher in Le Fluff's band: the bar comes under the usage limits.
  // A closed panel is left out.
  const side = await sideOf($)
  const text = JSON.stringify({ order: 20, rows, ...(side ? { panel: side } : {}) })
  if (text === handed) return
  handed = text
  try {
    await $.fs.write(`${leFluff}/progress-desk.json`, text)
  } catch {
    // Written again at the next look.
    handed = ''
  }
}

// ---------------------------------------------------------------------------
// Shell commands in the background: a Bash or PowerShell call that Claude Code moved to the background (run_in_background, or
// moved there when it ran long) answers "Command running in background with ID: <id>. Output is being written to: <file>".
// Claude Code writes the end into the last line of that file: "[exited with code N]", or "[killed]" for one that was stopped.
// So the mod notes the id and the file at the call, and looks at the end of the file once a second, reading only the last bytes,
// and only when the file's size changed. A command that was stopped with TaskStop ends at once. A subagent's commands are noted
// too, with its id, and drawn under its card; its own to-do list still stays off the bar.
//
// Monitor watches: a Monitor call answers "Monitor started (task <id>, expires in 20s …)", with { taskId, timeoutMs, persistent }
// as its record, and no file. Claude Code writes its output into a file all the same, <id>.output in the same tasks folder as the
// shell commands' files, with the same last line: "[exited with code N]" when its script ended, "[killed]" when it was stopped or
// its time was up. A watch ends, as far as the mod can tell, at the first of these:
// - TaskStop with its id: Stopped.
// - A task notification that names its id (in the main chat's or a subagent's conversation): "<status>completed</status>" is Done,
//   "failed" is Failed with the exit code its summary gives, "killed" is Stopped, and the event "[Monitor expired after …]" is
//   Time is up. The events in between carry no status and end nothing.
// - The last line of its file, once the tasks folder is known: from a shell command's file, or from a notification's <output-file>;
//   until then it is looked for beside the session's scratchpad folder, where Claude Code keeps it today.
// - Its time limit, which every watch but a persistent one has (at most 30 minutes, the answer gives it), and a minute more:
//   Time is up. A persistent watch ends at the latest after CMD_MAX_RUN, as Stopped. The end of the session stops every watch.
// A watch whose script prints the end line of another task's file (a watch on a background command's output) may look Done
// a little early, when that line is its own last line: the file cannot tell the two apart.

const MAX_COMMANDS = 50
// The end of the file is read with this many bytes at most, however large the file is.
const CMD_TAIL = 256
// A command that shows no end after this long is shown as Stopped, so no card runs for ever.
const CMD_MAX_RUN = 12 * 3600 * 1000
const BG_FILE = /written to:\s*(.+?\.output)/
const BG_ID = /\bID:\s*([\w-]{1,64})/
const BG_START = /^\s*Command running in background/
const EXIT_LINE = /\[(?:exited with code (-?\d+)|(killed))\]\s*$/

// The size of each command's file when it was last looked at.
const seenSize = new Map<string, number>()

// The task id and the output file from what a Bash or PowerShell call answered, or null for a call that ran in front.
const backgroundTask = (passed: unknown): { id: string; file: string } | null => {
  if (!passed || typeof passed !== 'object') return null
  const r = passed as { text?: unknown; result?: unknown; isError?: unknown; deny?: unknown }
  if (r.deny !== undefined || r.isError) return null
  const rec = r.result && typeof r.result === 'object' ? (r.result as Record<string, unknown>) : null
  const text = [r.text, r.result, rec?.stdout].filter((v): v is string => typeof v === 'string').join('\n')
  const named = typeof rec?.backgroundTaskId === 'string' && /^[\w-]{1,64}$/.test(rec.backgroundTaskId) ? rec.backgroundTaskId : ''
  // The answer of a call that ran in front never starts with these words, whatever it prints.
  if (!named && !BG_START.test(text)) return null
  const id = named || BG_ID.exec(text)?.[1]
  const file = BG_FILE.exec(text)?.[1]?.trim()
  return id && file ? { id, file } : null
}

// Notes a background command; true when the call started one. Never throws: a chat must not break for a card.
async function trackCommand($: EngineInterface, tool: string, args: Args, passed: unknown, agentId?: string): Promise<boolean> {
  try {
    const task = backgroundTask(passed)
    if (!task) return false
    const at = await $.clock.now()
    const run: BgCommand = {
      id: task.id,
      tool,
      title: clip(oneLine(args.description) || oneLine(args.command), MAX_TITLE),
      status: 'running',
      startedAt: at,
      file: task.file,
      ...(agentId ? { agentId } : {}),
    }
    taskFolder = folderOf(task.file) || taskFolder
    seenSize.delete(task.id)
    await update($, commands, list => [...list.filter(c => c.id !== run.id), run].slice(-MAX_COMMANDS))
    await update($, now, () => at)
    return true
  } catch {
    return false
  }
}

// TaskStop ended these commands.
async function stopCommands($: EngineInterface, args: Args, passed: unknown): Promise<void> {
  try {
    const r = passed as { deny?: unknown; isError?: unknown } | undefined
    if (!r || r.deny !== undefined || r.isError) return
    const id = oneLine(args.task_id) || oneLine(args.shell_id)
    if (!id) return
    const at = await $.clock.now()
    await update($, commands, list => list.map(c => (c.id === id && c.status === 'running' ? { ...c, status: 'stopped', endedAt: at } : c)))
  } catch {
    // The file's own last line says the same.
  }
}

type Ending = Pick<BgCommand, 'status' | 'exitCode' | 'isTimeUp'> & { file?: string }

// The folder Claude Code writes the task files of this session into, as a shell command's file or a notification showed it; ''
// while none was seen. A Monitor answer names no file, so its file is looked for here.
let taskFolder = ''
const folderOf = (file: string): string => /^(.*[\\/])[^\\/]+\.output$/.exec(file)?.[1] ?? ''
const fileIn = (folder: string, id: string): string => (folder ? `${folder}${id}.output` : '')

// Until then, the folder "tasks" beside the session's scratchpad folder, where Claude Code keeps the task files today; only a
// guess, so it is never noted on a card. null until looked for, once for each load of the mod.
let guessedFolder: string | null = null
async function guessFolder($: EngineInterface): Promise<string> {
  if (guessedFolder !== null) return guessedFolder
  guessedFolder = ''
  try {
    const dir = (await $.session.info()).scratchpadDir ?? ''
    const parent = /^(.*[\\/])scratchpad[\\/]?$/.exec(dir)?.[1]
    if (parent) guessedFolder = `${parent}tasks${parent.endsWith('\\') ? '\\' : '/'}`
  } catch {
    // No scratchpad: the notices, the time limit and TaskStop still end the card.
  }
  return guessedFolder
}

// A Monitor watch's time limit, as Claude Code takes it when its answer gives none: 5 minutes, and at most 30 minutes.
const MON_DEFAULT_MS = 300_000
const MON_MAX_MS = 1_800_000
// After its time limit a watch is over for sure a minute later, so its card never waits for a notice that does not come.
const MON_GRACE = 60_000
const MON_START = /^\s*Monitor started \(task ([\w-]{1,64})/

// Notes a Monitor watch; true when the call started one. Never throws: a chat must not break for a card.
async function trackMonitor($: EngineInterface, args: Args, passed: unknown, agentId?: string): Promise<boolean> {
  try {
    if (!passed || typeof passed !== 'object') return false
    const r = passed as { text?: unknown; result?: unknown; isError?: unknown; deny?: unknown }
    if (r.deny !== undefined || r.isError) return false
    const rec = r.result && typeof r.result === 'object' ? (r.result as Record<string, unknown>) : null
    const text = [r.text, r.result].filter((v): v is string => typeof v === 'string').join('\n')
    const named = typeof rec?.taskId === 'string' && /^[\w-]{1,64}$/.test(rec.taskId) ? rec.taskId : ''
    const id = named || MON_START.exec(text)?.[1]
    if (!id) return false
    const at = await $.clock.now()
    // The answer's own limit; else the call's, as Claude Code would take it. A persistent watch, or a limit of 0, has none.
    const given = typeof rec?.timeoutMs === 'number' && Number.isFinite(rec.timeoutMs) ? rec.timeoutMs : undefined
    const asked = typeof args.timeout_ms === 'number' && Number.isFinite(args.timeout_ms) ? Math.min(Math.max(args.timeout_ms, 0), MON_MAX_MS) : MON_DEFAULT_MS
    const limit = rec?.persistent === true ? 0 : (given ?? asked)
    const run: BgCommand = {
      id,
      tool: 'Monitor',
      kind: 'monitor',
      title: clip(oneLine(args.description) || oneLine(args.command) || oneLine((args.ws as { url?: unknown } | undefined)?.url), MAX_TITLE),
      status: 'running',
      startedAt: at,
      file: fileIn(taskFolder, id),
      ...(limit > 0 ? { deadline: at + limit + MON_GRACE } : {}),
      ...(agentId ? { agentId } : {}),
    }
    seenSize.delete(id)
    await update($, commands, list => [...list.filter(c => c.id !== run.id), run].slice(-MAX_COMMANDS))
    await update($, now, () => at)
    return true
  } catch {
    return false
  }
}

const NOTICE = /<task-notification>([\s\S]*?)<\/task-notification>/g
const tag = (body: string, name: string): string => new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(body)?.[1]?.trim() ?? ''

// How a task notification says a Monitor watch ended, or null for one of its events, which end nothing.
const noticeEnd = (body: string): Ending | null => {
  const status = tag(body, 'status').toLowerCase()
  if (status === 'completed') return { status: 'done', exitCode: 0 }
  if (status === 'failed') {
    const code = /\(exit(?: code)? (-?\d+)\)/.exec(tag(body, 'summary'))?.[1]
    return code === undefined ? { status: 'failed' } : { status: 'failed', exitCode: Number(code) }
  }
  if (status === 'killed' || status === 'stopped') return { status: 'stopped' }
  if (/expired|timed?[ _-]?out/.test(status) || /\[Monitor expired\b/.test(tag(body, 'event'))) return { status: 'stopped', isTimeUp: true }
  return null
}

// Ends the Monitor watches that a task notification says ended, and learns the tasks folder from it. Never throws.
async function noteNotices($: EngineInterface, text: string): Promise<void> {
  try {
    if (!text.includes('<task-notification>')) return
    const ended = new Map<string, Ending>()
    for (const match of text.matchAll(NOTICE)) {
      const body = match[1] ?? ''
      const id = tag(body, 'task-id')
      if (!id) continue
      const file = tag(body, 'output-file')
      if (file && !taskFolder) taskFolder = folderOf(file)
      const how = noticeEnd(body)
      if (how) ended.set(id, file ? { ...how, file } : how)
    }
    if (ended.size === 0) return
    const list = await read($, commands)
    if (!list.some(c => c.kind === 'monitor' && c.status === 'running' && ended.has(c.id))) return
    const at = await $.clock.now()
    await update($, commands, cmds =>
      cmds.map(c => {
        const how = c.kind === 'monitor' && c.status === 'running' ? ended.get(c.id) : undefined
        return how ? { ...c, ...how, endedAt: at } : c
      }),
    )
    await update($, now, () => at)
  } catch {
    // The file, the time limit or TaskStop says the same.
  }
}

// The text a row of a conversation carries, for the task notifications in it.
const rowText = (content: unknown): string =>
  Array.isArray(content)
    ? content
        .map(block => (block && typeof block === 'object' && (block as { type?: unknown }).type === 'text' ? String((block as { text?: unknown }).text ?? '') : ''))
        .join('\n')
    : typeof content === 'string'
      ? content
      : ''

// The end of the session stops every watch it started.
async function stopMonitors($: EngineInterface): Promise<void> {
  try {
    const list = await read($, commands)
    if (!list.some(c => c.kind === 'monitor' && c.status === 'running')) return
    const at = await $.clock.now()
    await update($, commands, cmds => cmds.map(c => (c.kind === 'monitor' && c.status === 'running' ? { ...c, status: 'stopped', endedAt: at } : c)))
  } catch {
    // Nothing to keep.
  }
}

// How the end of a command's file says it ended, or null while it runs or the file cannot be read.
async function lookAtFile($: EngineInterface, c: BgCommand, file: string, at: number): Promise<Ending | null> {
  try {
    const { size } = await $.fs.stat(file)
    // The end is only looked for when the file grew: a test log can be many MB.
    if (seenSize.get(c.id) === size) return null
    const offset = Math.max(0, size - CMD_TAIL)
    const tail = String(await $.fs.read(file, { offset, length: size - offset }))
    seenSize.set(c.id, size)
    const end = EXIT_LINE.exec(tail)
    if (!end) return null
    // A watch that was killed once its time limit ran out ended by its time. Its clock started a moment before the mod's did.
    const isLate = c.kind === 'monitor' && c.deadline !== undefined && at >= c.deadline - MON_GRACE - 2000
    if (end[2]) return isLate ? { status: 'stopped', isTimeUp: true } : { status: 'stopped' }
    const code = Number(end[1])
    return code === 0 ? { status: 'done', exitCode: 0 } : { status: 'failed', exitCode: code }
  } catch {
    // The file is not there yet, or cannot be read now: looked at again.
    return null
  }
}

// How a running command ended, or null while it runs.
async function lookAtCommand($: EngineInterface, c: BgCommand, at: number): Promise<Ending | null> {
  if (at - c.startedAt > CMD_MAX_RUN) return { status: 'stopped' }
  // A watch noted before the tasks folder was known looks for its file there once it is, and beside the scratchpad until then.
  const file = c.file || (c.kind === 'monitor' ? fileIn(taskFolder || (await guessFolder($)), c.id) : '')
  const how = file ? await lookAtFile($, c, file, at) : null
  if (how) return file === c.file ? how : { ...how, file }
  if (c.deadline !== undefined && at > c.deadline) return { status: 'stopped', isTimeUp: true }
  return null
}

async function watchCommands($: EngineInterface): Promise<void> {
  const running = (await read($, commands)).filter(c => c.status === 'running')
  if (running.length === 0) return
  // After a reload of the mod the folder is found again in the files it noted.
  if (!taskFolder) taskFolder = (await read($, commands)).map(c => folderOf(c.file)).find(Boolean) ?? ''
  const at = await $.clock.now()
  const ended = new Map<string, Ending>()
  for (const c of running) {
    const how = await lookAtCommand($, c, at)
    if (how) ended.set(c.id, how)
  }
  if (ended.size === 0) return
  await update($, commands, list =>
    list.map(c => {
      const how = ended.get(c.id)
      return how && c.status === 'running' ? { ...c, ...how, endedAt: at } : c
    }),
  )
  await update($, now, () => at)
}

export const register: Register = (on, options) => {
  on('session.start', async ($, e, next) => {
    // Read first, so the terminal draws no row of its own while the rest of the start runs.
    leFluff = (await $.env.get('LEFLUFF_BAND').catch(() => undefined)) || undefined
    hasButtons = !!leFluff && (await $.env.get('LEFLUFF_BAND_BUTTONS').catch(() => undefined)) === '1'
    handed = ''
    progressHanded = ''
    // A /clear or a compact goes on in the same process, and the helper chats' cost goes on with it.
    if (e.source !== 'clear' && e.source !== 'compact') seenHelpers.clear()
    Object.assign(me, { started: leFluff ? await $.clock.now() : 0, tokens: 0, costUsd: 0, contextTokens: 0, contextMax: 0, activity: '' })
    const started = await next(e)
    isNewTask = false
    // A reload goes on with the turn and the working time where they were; a new process starts with none.
    const worked = await read($, work)
    isTurnOn = worked.isTurnOn
    workedMs = worked.workedMs
    workTickAt = worked.tickAt
    isWorkingNow = worked.isWorking
    lang = await detectLang($, options.language)
    inDesktop = (await $.env.get('CLAUDE_CODE_ENTRYPOINT').catch(() => undefined)) === 'claude-desktop'
    hasDesktopList = false
    if (!inDesktop) await $.tool.register({
      name: 'plan',
      description:
        'Draw your to-do list as the progress bar above the prompt. A new message from the user clears the bar, so when a message starts ' +
        'work of 2 or more steps, call this first, before your other tool calls, with every step in order, each pending, in_progress or completed. ' +
        'Call it again whenever a step finishes, with the same steps unless the plan really changed, and mark the last step completed before your final answer. ' +
        'While a goal with a number of tries runs, also send try, and call it again when each new try starts.',
      inputSchema: {
        type: 'object',
        properties: {
          steps: {
            type: 'array',
            description: 'Every step, in order.',
            items: {
              type: 'object',
              properties: {
                text: { type: 'string', description: 'The step in a few plain words.' },
                status: { type: 'string', enum: ['pending', 'in_progress', 'completed'] },
              },
              required: ['text', 'status'],
            },
          },
          try: { type: 'integer', minimum: 1, description: 'Only for work in counted tries, such as a goal that says "stop after 30 tries": the number of the try you are on now.' },
          tries: { type: 'integer', minimum: 1, description: 'With try: how many tries there are in all, when that is set.' },
        },
        required: ['steps'],
      },
      // In front, not behind ToolSearch: a hidden tool never gets called.
      isDeferred: false,
    })
    await $.command.register({
      name: 'desk',
      description: 'Show or hide the panel of subagents: what each is doing, with model, context, cost and time',
    })

    // Ticks the running agents' and commands' clocks, and looks for the end of each background command; quiet when nothing runs.
    $.clock.every(1000, () => {
      void (async () => {
        try {
          await watchCommands($)
          await workClock($)
          await followGoal($)
          await closeWhenQuiet($, closeAfterOf(options.closeAfter))
          const list = await read($, agents)
          const cmds = await read($, commands)
          const f = await read($, flow)
          const isMoving = isWorkingNow && !!f && !f.isFinished && !f.isFinishing && f.done < f.total
          if (!isMoving && !list.some(a => a.status === 'running') && !cmds.some(c => c.status === 'running')) return
          const at = await $.clock.now()
          await update($, now, () => at)
        } catch {
          // Looked at again a second later.
        }
      })()
    })

    if (leFluff) {
      // Clicks from before this start were answered already.
      pressSeen = Math.max(0, ...(await pressesOf($)).map(press => press.n))
      // A click is looked for often, so a button answers quickly. A start again in the same
      // process, such as after /clear, keeps one look going, not two.
      pressTimer?.cancel()
      pressTimer = hasButtons ? $.clock.every(500, () => void readPresses($)) : null
      // The list, the agents, the helper chats and the width all change the drawing, so it is looked at
      // once a second and written only when it changed. The first helper chat opens the panel once, as
      // the first subagent does.
      helpers = []
      const look = async () => {
        if ((await readHelpers($)) && options.autoOpen !== 'never') await autoOpen($, 'any-agent')
        await handOver($)
        await writeProgress($)
      }
      $.clock.every(1000, () => void look())
      await look()
      // Takes down a row the terminal drew before this start had read where it runs.
      $.ui.invalidate('ui.render')
    }
    return started
  })

  on('command.run', { command: 'desk' }, async ($, e) => {
    // `/desk open` opens the panel, or brings it forward from behind another tab, without toggling it.
    if ((e.args ?? '').trim() === 'open') {
      if (leFluff) {
        await showInLeFluff($, true)
        return { text: tr().opened }
      }
      const at = await $.clock.now()
      await update($, now, () => at)
      await $.ui.open({ id: PANE, title: tr().pane })
      return { text: tr().opened }
    }
    const isOpen = await togglePane($)
    return { text: isOpen ? tr().opened : tr().closed }
  })

  on('tool.call', async ($, e, next) => {
    const tool = e.tool as string
    const args = e as unknown as Args
    const agentId = e.agentId
    // Only the main chat keeps the bar. A subagent that calls this tool gets an answer instead of an
    // error, because nothing stands behind the tool but this hook.
    if (agentId && tool === OWN_TOOL) return { result: 'Only the main chat keeps a plan. Carry on with your task.' } as never
    // A subagent's call: show what it is doing. A subagent's own to-do list stays off the bar. Its background commands and
    // Monitor watches get cards under its own card; TaskStop ends one.
    if (agentId) {
      await update($, agents, list => list.map(a => (a.agentId === agentId ? { ...a, stepNote: activity(tool, args) } : a)))
      const passed = await next(e)
      if (tool === 'Bash' || tool === 'PowerShell') await trackCommand($, tool, args, passed, agentId)
      else if (tool === 'Monitor') await trackMonitor($, args, passed, agentId)
      else if (tool === 'TaskStop') await stopCommands($, args, passed)
      return passed
    }
    if (tool === OWN_TOOL) {
      isListSeen = true
      if (hasDesktopList) return { result: DESKTOP_ONLY } as never
      const before = await read($, flow)
      const prev = await read($, plan)
      const steps = nextSteps(tool, prev, args, undefined)
      if (!steps) return { result: 'Not drawn: send steps as a list of { text, status }.' } as never
      const tryNow = triesIn(args.try)
      await applySteps($, steps, { now: tryNow, of: triesIn(args.tries) })
      const g = await readGoal($)
      const asked = !tryNow && isGoalOn(g) && g.limit ? ` ${askTry(g)}` : ''
      const drawn = `Drawn: ${steps.filter(step => step.status === 'completed').length} of ${steps.length} steps done.${asked}`
      return { result: isReplan(before, prev, steps) ? `${drawn} ${REPLAN.replace('Progress bar: t', 'T')}` : drawn } as never
    }
    if (!LIST_TOOLS.has(tool)) {
      // Inside Le Fluff the chat that opened this one shows what it does now, in the same words as for a subagent.
      if (leFluff) me.activity = activity(tool, args)
      const passed = await next(e)
      // A shell command in the background and a Monitor watch get a card; TaskStop ends one.
      if (tool === 'Bash' || tool === 'PowerShell') {
        if ((await trackCommand($, tool, args, passed)) && options.autoOpen !== 'never') await autoOpen($, 'any-agent').catch(() => undefined)
      } else if (tool === 'Monitor') {
        if ((await trackMonitor($, args, passed)) && options.autoOpen !== 'never') await autoOpen($, 'any-agent').catch(() => undefined)
      } else if (tool === 'TaskStop') await stopCommands($, args, passed)
      turnCalls++
      if (!inDesktop && !hasDesktopList && passed && typeof passed === 'object' && !('deny' in passed) && isTryLate() && goalNow) {
        const noted = (passed as { context?: readonly string[] }).context ?? []
        return { ...passed, context: [...noted, lateTry(goalNow)] } as never
      }
      if (isListSeen || isNudged || inDesktop || hasDesktopList || turnCalls < NUDGE_AFTER || !passed || typeof passed !== 'object' || 'deny' in passed) return passed
      isNudged = true
      const had = (passed as { context?: readonly string[] }).context ?? []
      return { ...passed, context: [...had, NUDGE] } as never
    }

    isListSeen = true
    if (tool === PLAN_TOOL || tool === WRAP_TOOL) hasDesktopList = true
    const ran = await next(e)
    const outcome = ran as { deny?: string; isError?: boolean; result?: unknown } | undefined
    if (outcome?.deny === undefined && !outcome?.isError) {
      const before = await read($, flow)
      const prev = await read($, plan)
      const steps = nextSteps(tool, prev, args, outcome?.result, before === null || !!before.isRow)
      if (steps) await applySteps($, steps)
      // Only a whole list can jump; TaskCreate adds one step, and the desktop's changes tick steps off.
      const isWhole = tool === 'TodoWrite' || (tool === PLAN_TOOL && Array.isArray(args.items))
      if (steps && isWhole && isReplan(before, prev, steps) && ran && typeof ran === 'object') {
        const had = (ran as { context?: readonly string[] }).context ?? []
        return { ...ran, context: [...had, REPLAN] } as never
      }
    }
    return ran
  })

  on('prompt.submit', async ($, e, next) => {
    // A compact goes on with the same work. A message typed while the chat works takes the list off when
    // it starts a turn of its own; one the running turn takes in keeps it.
    isNewTask = PERSON.has(e.origin?.kind) && !e.isMeta && e.command?.name !== 'compact'
    // A task notification may say that a Monitor watch ended.
    if (e.origin?.kind === 'task-notification') await noteNotices($, String(e.text ?? ''))
    // A subagent's report, a finished background job or another session's message that starts a turn of its own,
    // while the list has open steps: the chat is reminded to tick what this turn finishes. Not in the desktop app,
    // which keeps its own list.
    const f = await read($, flow)
    const isCarryOn = !PERSON.has(e.origin?.kind) && e.turnId === undefined && !e.command && !inDesktop && !hasDesktopList
    if (isCarryOn && isOpenList(f)) return next({ ...e, context: [...(e.context ?? []), carryOnNote(f, await read($, plan))] })
    return next(e)
  })

  // A task notification that reaches a conversation, the main chat's or a subagent's, while its turn runs: folded into the
  // turn, kept as a queued message, or in the queue's own record. Only these rows are looked at; each is kept as it is, and
  // only its text is read.
  on('session.append', { door: ['delivery', 'attachment', 'queue'] }, async ($, e, next) => {
    const kept = await next(e)
    await noteNotices($, rowText(e.message?.content))
    return kept
  })

  on('turn.start', async ($, e, next) => {
    // Only the main chat's turns.
    if (e.agentId !== undefined) return next(e)
    isTurnOn = true
    await workClock($)
    // Each turn counts its own tool calls for the reminder; a message the running turn takes in does not start it over.
    turnCalls = 0
    isListSeen = false
    isNudged = false
    // A turn that starts with a person's message; a continuation starts with none. A goal that /goal or Claude's
    // proposal set is a new task too, with the goal as its title.
    const goalTitle = goalTitleOf(e.text)
    if ((isNewTask && e.text !== '') || goalTitle) {
      isNewTask = false
      // The list of the task before goes; the bar shows this message at once, until the chat's list comes.
      await showRow($, goalTitle ?? plainTitle(e.text))
    } else {
      const f = await read($, flow)
      // A list that was Done and is kept for this turn, as for a finished background job: the chat works on it again.
      if (f?.isFinished && !f.isRow) await applySteps($, await read($, plan))
      else if (!f || (f.isRow && f.isFinished)) {
        const g = await readGoal($)
        await showRow($, isGoalOn(g) ? goalTitleFor(g) : tr().carryingOn)
      }
    }
    return next(e)
  })

  on('session.end', async ($, e, next) => {
    // A /clear ends the conversation, and the process goes on with a new one: no list from the one before.
    // No session.start comes for it.
    if (e.reason === 'clear') {
      isNewTask = false
      await update($, plan, () => [])
      await hideBar($)
    } else await stopMonitors($)
    return next(e)
  })

  on('agent.spawn', async ($, e, next) => {
    const started = await next(e)
    if (started.deny !== undefined) return started

    const at = await $.clock.now()
    await update($, agents, list => {
      const round = 1 + list.filter(a => norm(a.description) === norm(e.description) && e.description).length
      const run: AgentRun = {
        id: started.agentId ?? e.tool_use_id,
        agentId: started.agentId,
        type: e.subagentType,
        description: e.description,
        model: started.model,
        status: 'running',
        startedAt: at,
        contextTokens: 0,
        contextMax: windowOf(started.model),
        tokens: 0,
        costUsd: 0,
        steps: 0,
        round,
      }
      return [...list.filter(a => a.id !== run.id), run].slice(-200)
    })
    await update($, now, () => at)
    if (options.autoOpen !== 'never') await autoOpen($, 'any-agent')
    return started
  })

  // Each model request of a subagent: live context, tokens and cost.
  on('turn.step', async function* ($, e, next) {
    const result = yield* next(e)
    const agentId = e.agentId
    const usage = result.usage
    // The main chat's own requests, for the card its opener draws (see writeProgress).
    if (!agentId && usage && leFluff) {
      const model = usage.model || e.model
      me.contextTokens = (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0) + (usage.cache_creation_input_tokens || 0) + (usage.output_tokens || 0)
      me.contextMax = windowOf(model)
      me.tokens += me.contextTokens
      me.costUsd += costOf(model, usage, true)
    }
    if (!agentId || !usage) return result

    const model = usage.model || e.model
    await update($, agents, list =>
      list.map((a): AgentRun =>
        a.agentId !== agentId
          ? a
          : {
              ...a,
              model,
              effort: typeof e.effort === 'string' ? e.effort : a.effort,
              status: 'running',
              endedAt: undefined,
              contextTokens:
                (usage.input_tokens || 0) +
                (usage.cache_read_input_tokens || 0) +
                (usage.cache_creation_input_tokens || 0) +
                (usage.output_tokens || 0),
              contextMax: windowOf(model),
              tokens:
                a.tokens +
                (usage.input_tokens || 0) +
                (usage.output_tokens || 0) +
                (usage.cache_read_input_tokens || 0) +
                (usage.cache_creation_input_tokens || 0),
              costUsd: a.costUsd + costOf(model, usage, true),
              steps: a.steps + 1,
            },
      ),
    )
    return result
  })

  on('turn.complete', async ($, e, next) => {
    const agentId = e.agentId
    if (agentId) {
      const at = await $.clock.now()
      await update($, agents, list =>
        list.map((a): AgentRun => {
          if (a.agentId !== agentId) return a
          // A run whose steps went unseen still gets the turn's own sum.
          const fallback = a.steps === 0 && e.usage
          return {
            ...a,
            status: e.reason === 'answer' ? 'done' : 'failed',
            endedAt: at,
            ...(fallback && e.usage
              ? {
                  model: e.usage.model || a.model,
                  tokens:
                    e.usage.input_tokens +
                    e.usage.output_tokens +
                    e.usage.cache_read_input_tokens +
                    e.usage.cache_creation_input_tokens,
                  costUsd: costOf(e.usage.model || a.model, e.usage, false),
                }
              : {}),
          }
        }),
      )
      await update($, now, () => at)
    } else {
      isTurnOn = false
      await workClock($, true)
      // The main chat's answer is done: a list with every step ticked is Done now, and so is a turn that sent no list.
      // Not while a goal's check waits for background work: then the goal goes on once that work has ended.
      const f = await read($, flow)
      const isHeld = (await readGoal($))?.stage === 'held'
      if (isHeld) {
        // The bar stays as it is and says "Check waits".
      } else if (f?.isFinishing) await applySteps($, await read($, plan))
      else if (f?.isRow && !f.isFinished) await finishRow($, f)
      // Nothing is going on now.
      if (leFluff) me.activity = ''
    }
    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const s = tr()
    const ui = $.ui.resolve(e)
    const { Box, Text, Button } = ui
    const list = await read($, agents)
    const f = await read($, flow)
    const p: Panel = await read($, panel)
    const at = Math.max(await read($, now), ...list.map(a => a.startedAt), 0)

    const running = list.filter(a => a.status === 'running').reverse()
    const finished = list.filter(a => a.status !== 'running').reverse()
    const cmds = await read($, commands)
    const byWho = commandsOf(cmds)
    const runningCmds = byWho.running
    const finishedCmds = byWho.finished
    const cmdAt = Math.max(at, ...cmds.map(c => c.startedAt))
    const finishedCount = finished.length + finishedCmds.length
    const planned = plannedOf(f, list)
    const t = totals(list, at, await helperTotals($))
    // The pane's title says "Agents"; inside, only the flow's own name.
    const title = f && !f.isFinished ? f.title : ''

    const toggleCompact = (
      <Button
        key="compact"
        label={p.isCompact ? s.expand : s.collapse}
        plain
        onPress={() => update($, panel, prev => ({ ...prev, isCompact: !prev.isCompact }))}
      />
    )
    const toggleDone = (
      <Button
        key="done"
        label={`${p.isDoneCollapsed ? (isRtl() ? '◂' : '▸') : '▾'} ${s.finished} · ${finishedCount}`}
        plain
        onPress={() => update($, panel, prev => ({ ...prev, isDoneCollapsed: !prev.isDoneCollapsed }))}
      />
    )
    const isEmpty = list.length === 0 && planned.length === 0
    const summary = `≈${fmtCost(t.cost)}, ${fmtTokens(t.tokens)} ${s.tokensWord}, ${fmtTime(t.time)}`

    if (e.surface === 'desktop' && 'Svg' in ui) {
      const { Svg } = ui
      const W = Math.max(240, Math.min(900, (e.props.bodyColumns || 40) * 8 - 8))
      const section = (key: string, text: string) => (
        <Text key={key} dimColor>
          {text}
        </Text>
      )

      // In Hebrew the column hugs the right edge: section heads and buttons right-aligned.
      const align = isRtl() ? 'flex-end' : undefined
      if (p.isCompact) {
        return (
          <Box flexDirection="column" gap={1} alignItems={align}>
            <Svg source={compactSvg(W, list, planned, t)} alt={`${list.length} ${s.agentsCount}, ${summary}`} width={W} height={32} />
            {toggleCompact}
          </Box>
        )
      }
      const shownDone = p.isDoneCollapsed ? 0 : finished.length
      const shownDoneCmds = p.isDoneCollapsed ? 0 : finishedCmds.length
      const lines =
        1 + (isEmpty ? 1 : 0) + (running.length > 0 ? 1 : 0) + (runningCmds.length > 0 ? 1 : 0) + (finishedCount > 0 ? 1 : 0) + (planned.length > 0 ? 1 : 0)
      const shownSubCmds = byWho.subCount(running) + (p.isDoneCollapsed ? 0 : byWho.subCount(finished))
      const gridH =
        headerHeight(title) +
        lines * LINE_H +
        (running.length + shownDone) * 66 +
        (runningCmds.length + shownDoneCmds + shownSubCmds) * CMD_H +
        planned.length * 46
      // An agent's card, with its own commands under it, moved in.
      const agentCard = (a: AgentRun, word: string) => [
        <Svg key={a.id} source={agentSvg(W, a, at)} alt={`${a.description}: ${modelName(a.model)}, ${word}`} width={W} height={66} />,
        ...byWho
          .of(a)
          .map(c => <Svg key={`cmd-${c.id}`} source={commandSvg(W, c, cmdAt, SUB_INSET)} alt={commandAlt(c, cmdAt)} width={W} height={CMD_H} />),
      ]
      return (
        <Box flexDirection="column">
          {/* The grid sizes the pane; the content is placed over it, as an
              absolute Box paints over the siblings before it. */}
          {gridTiles(gridH).map((tileH, i) => (
            <Svg key={`grid-${i}`} source={gridSvg(W, tileH)} alt="dotted grid" width={W} height={tileH} />
          ))}
          <Box flexDirection="column" position="absolute" top={0} left={0} right={0} alignItems={align}>
            <Svg source={headerSvg(W, title, t)} alt={title ? `${title}: ${summary}` : summary} width={W} height={headerHeight(title)} />
            {toggleCompact}
            {isEmpty && <Text dimColor>{s.empty}</Text>}
            {running.length > 0 && section('h-run', `${s.running} · ${running.length}`)}
            {running.flatMap(a => agentCard(a, s.isRunning))}
            {runningCmds.length > 0 && section('h-cmd', `${s.commands} · ${runningCmds.length}`)}
            {runningCmds.map(c => (
              <Svg key={`cmd-${c.id}`} source={commandSvg(W, c, cmdAt)} alt={commandAlt(c, cmdAt)} width={W} height={CMD_H} />
            ))}
            {finishedCount > 0 && toggleDone}
            {!p.isDoneCollapsed && finished.flatMap(a => agentCard(a, s.isFinished))}
            {!p.isDoneCollapsed &&
              finishedCmds.map(c => (
                <Svg key={`cmd-${c.id}`} source={commandSvg(W, c, cmdAt)} alt={commandAlt(c, cmdAt)} width={W} height={CMD_H} />
              ))}
            {planned.length > 0 && section('h-plan', `${s.planned} · ${planned.length}`)}
            {planned.map(pl => (
              <Svg key={`plan-${pl.n}`} source={plannedSvg(W, pl)} alt={`${pl.n}. ${pl.title}: ${s.isPlanned}`} width={W} height={46} />
            ))}
          </Box>
        </Box>
      )
    }

    // Terminal: the same content in text rows.
    const cols = Math.max(24, e.props.bodyColumns || 40)
    const barW = Math.max(6, Math.min(20, cols - 34))
    const row = (a: AgentRun) => {
      const tier = tierOf(a.type)
      const color = colorOf(tier)
      const ctx = ctxOf(a)
      const progress = progressOf(a)
      const model = runModel(a)
      const steps = a.status === 'running' && a.stepNote ? `${a.stepNote} · ` : ''
      return (
        <Box key={a.id} flexDirection="column" marginBottom={1}>
          <Box flexDirection="row" gap={1}>
            <Text color={color}>▣</Text>
            <Text bold wrap="truncate-end">
              {a.description || a.type}
            </Text>
            <Text color={a.status === 'failed' ? 'red' : a.status === 'done' ? 'green' : color}>{STATUS_GLYPH[a.status]}</Text>
          </Box>
          <Text dimColor wrap="truncate-end">
            {'  '}
            {tier === 'other' ? a.type : tierWord(tier)} · {model}
            {a.round > 1 ? ` · ${s.round} ${a.round}` : ''}
          </Text>
          <Text wrap="truncate-end">
            {'  '}
            {progress === null ? <Text dimColor>{ctxBar(ctx, barW)}</Text> : <Text color={color}>{ctxBar(progress * 100, barW)}</Text>}
            <Text dimColor>
              {' '}
              {steps}{s.ctx} {ctx}% · {fmtTokens(a.contextTokens)} ≈{fmtCost(a.costUsd)} {fmtTime(elapsed(a, at))}
            </Text>
          </Text>
        </Box>
      )
    }

    // A shell command: its words, its state and its time, as text.
    // A subagent's own command is moved in under its card, after a thin corner.
    const cmdRow = (c: BgCommand, isSub = false) => (
      <Box key={`cmd-${c.id}`} flexDirection="column" marginBottom={1}>
        <Box flexDirection="row" gap={1}>
          {isSub && <Text dimColor>{isRtl() ? '┘' : '└'}</Text>}
          <Text color={commandColor(c)}>▸</Text>
          <Text bold wrap="truncate-end">
            {commandTitle(c)}
          </Text>
        </Box>
        <Text dimColor wrap="truncate-end">
          {isSub ? '    ' : '  '}
          <Text color={commandColor(c)}>{commandState(c)}</Text> · {fmtTime(commandElapsed(c, cmdAt))}
        </Text>
      </Box>
    )
    const agentRows = (a: AgentRun) => [row(a), ...byWho.of(a).map(c => cmdRow(c, true))]

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" justifyContent="space-between">
          <Text bold wrap="truncate-end">
            {title}
          </Text>
          {toggleCompact}
        </Box>
        <Text dimColor>
          ≈{fmtCost(t.cost)} · {fmtTokens(t.tokens)} {s.tokensWord} · {fmtTime(t.time)}
        </Text>
        {p.isCompact ? (
          <Text wrap="truncate-end">
            {[...running, ...finished].map(a => (
              <Text key={a.id} color={colorOf(tierOf(a.type))}>
                {STATUS_GLYPH[a.status]}{' '}
              </Text>
            ))}
            {planned.map(pl => (
              <Text key={`plan-${pl.n}`} dimColor>
                ◷{' '}
              </Text>
            ))}
          </Text>
        ) : (
          <Box flexDirection="column" marginTop={1}>
            {isEmpty && <Text dimColor>{s.empty}</Text>}
            {running.length > 0 && <Text dimColor>{s.running} · {running.length}</Text>}
            {running.flatMap(agentRows)}
            {runningCmds.length > 0 && <Text dimColor>{s.commands} · {runningCmds.length}</Text>}
            {runningCmds.map(c => cmdRow(c))}
            {finishedCount > 0 && toggleDone}
            {!p.isDoneCollapsed && finished.flatMap(agentRows)}
            {!p.isDoneCollapsed && finishedCmds.map(c => cmdRow(c))}
            {planned.length > 0 && <Text dimColor>{s.planned} · {planned.length}</Text>}
            {planned.map(pl => {
              const tier = pl.tier in TIER_COLOR ? pl.tier : 'other'
              return (
                <Box key={`plan-${pl.n}`} flexDirection="column" marginBottom={1}>
                  <Text dimColor wrap="truncate-end">
                    <Text color={colorOf(tier)}>▢</Text> {pl.n}. {pl.title} ◷
                  </Text>
                  <Text dimColor wrap="truncate-end">
                    {'  '}
                    {tierWord(tier)} · {tierModel(tier)}
                    {pl.after.length ? ` · ${s.after} ${pl.after.join(', ')}` : ''}
                  </Text>
                </Box>
              )
            })}
          </Box>
        )}
      </Box>
    )
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    // Inside Le Fluff the row is handed over as a drawing (see handOver), so the terminal draws none of its own.
    if (leFluff && e.surface === 'terminal') {
      columns = e.props.bodyColumns || columns
      return next(e)
    }
    const stored = await read($, flow)
    if (stored === null || e.props.hasSurvey) return next(e)
    await readGoal($)
    // `now` is read, so the row is drawn again each second while the clock moves the bar.
    const f = moving(stored, workedAt(Math.max(await read($, now), workTickAt)))
    // Draw this row with the other mods' bands beneath it. Claude Code's own placeholder ({ type: 'engine' }) is
    // never nested: the desktop drops a band that nests it.
    const drawn = await Promise.resolve(next(e)).catch(() => null)
    const below = drawn && typeof drawn === 'object' && (drawn as { type?: string }).type !== 'engine' ? drawn : null

    const ui = $.ui.resolve(e)
    const { Box, Text, Button } = ui
    const list = await read($, agents)
    const crew = list.length + plannedOf(f, list).length
    const isWorking = list.some(a => a.status === 'running') || isBusyFlow(f)
    const crewButton = (
      <Button key="desk-agents" label={`×${crew}`} plain onPress={() => void togglePane($)} />
    )
    const percent = `${Math.round(ratio(f) * 100)}%`
    const dismiss = (
      <Button
        key="desk-dismiss"
        label="✕"
        plain
        role="dismiss"
        onPress={() => update($, flow, () => null)}
      />
    )

    // The terminal's element table is completed with an `Svg` that draws nothing: test the surface too.
    if (e.surface !== 'terminal' && 'Svg' in ui) {
      const { Svg } = ui
      // About 8 CSS px per reported column; the rest is the count, the dismiss
      // and their gaps. No floor above the slot: a row wider than it would wrap.
      const width = Math.max(180, Math.min(1600, (e.props.bodyColumns || 100) * 8 - 96))
      return (
        <Box flexDirection="column">
          <Box flexDirection={isRtl() ? 'row-reverse' : 'row'} alignItems="center" gap={1}>
            <Svg source={rowSvg(f, width, isWorking)} alt={`${f.title}: ${label(f)}, ${percent}`} width={width} height={H} />
            {crewButton}
            {dismiss}
          </Box>
          {below}
        </Box>
      )
    }

    const cols = e.props.bodyColumns
    const titleW = Math.max(8, Math.min(30, f.title.length + 2, Math.floor(cols / 3)))
    const width = Math.max(6, Math.min(40, cols - titleW - 32))
    return (
      <Box flexDirection="column">
        <Box flexDirection="row" gap={2}>
          <Box width={titleW} flexShrink={0}>
            <Text color={f.isFinished ? DONE : ACCENT}>● </Text>
            <Text wrap="truncate-end">{f.title}</Text>
          </Box>
          <Text color={f.isFinished ? DONE : ACCENT}>{barText(f, width)}</Text>
          <Text bold>{label(f)}</Text>
          <Text dimColor>{percent}</Text>
          <Text color={CLAY}>▣</Text>
          {crewButton}
          {dismiss}
        </Box>
        {below}
      </Box>
    )
  })
}
