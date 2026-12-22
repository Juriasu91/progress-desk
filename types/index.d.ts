export type Phase = 'plan' | 'design' | 'delegate' | 'review' | 'close'

export type PlanStatus = 'pending' | 'in_progress' | 'completed'

export type PlanStep = {
  text: string
  status: PlanStatus
  /** TaskCreate's id, which TaskUpdate names the step by. */
  id?: string
}

export type PlannedTask = {
  title: string
  tier: string
  after: number[]
}

export type Flow = {
  title: string
  total: number
  done: number
  running: number
  phase: Phase
  isFinished: boolean
  /** Every step is ticked, and the chat's turn still runs: the bar says Finishing until it ends. */
  isFinishing?: boolean
  /** Steps are still open, and nothing goes on: the chat's turn is over, so the bar says Waiting for you. */
  isWaiting?: boolean
  /** The chat's working time (ms, in this process) when the step in front started; the bar moves on from there. */
  startedAt?: number
  /** How long each step done in this list took, in working time (ms). */
  stepsMs?: number[]
  /** How long the step in front is guessed to take (ms). */
  guessMs?: number
  /** Only while drawn: the part of the step in front that the clock has filled, 0 to 0.9. */
  fill?: number
  /** The bar of a turn while the chat has sent no list: the first words of its message, or Carrying on. */
  isRow?: boolean
  /** The try Claude gave with its list, and how many there are in all, for work in counted tries. */
  tryNow?: number
  tryOf?: number
  /** When it gave the try (ms); goal-loop reads it. */
  tryAt?: number
  tasks: PlannedTask[]
}

export type AgentStatus = 'running' | 'done' | 'failed'

export type AgentRun = {
  id: string
  agentId?: string
  type: string
  description: string
  model: string
  effort?: string
  status: AgentStatus
  startedAt: number
  endedAt?: number
  contextTokens: number
  contextMax: number
  tokens: number
  costUsd: number
  steps: number
  round: number
  /** What the subagent is doing now, read from its latest tool call. */
  stepNote?: string
}

export type CommandStatus = 'running' | 'done' | 'failed' | 'stopped'

/**
 * A shell command the chat runs in the background (Bash or PowerShell with run_in_background), or a Monitor watch, as the
 * Agents panel shows it: the main chat's own, or a subagent's, under that subagent's card.
 */
export type BgCommand = {
  /** The background task's id, as the tool result names it. */
  id: string
  tool: string
  /** The words the chat gave the command, else the start of the command. */
  title: string
  status: CommandStatus
  startedAt: number
  endedAt?: number
  /** Set when it ended with an exit code. */
  exitCode?: number
  /** Where Claude Code writes the command's output; the end of the command is the last line of it. '' while not known. */
  file: string
  /** 'monitor' for a Monitor watch; absent for a shell command. */
  kind?: 'monitor'
  /** The subagent that started it; absent for the main chat's own. */
  agentId?: string
  /** A Monitor watch: when its time limit is over for sure; absent for a watch with no limit. */
  deadline?: number
  /** A Monitor watch that ended at its time limit. */
  isTimeUp?: boolean
}

/** The chat's working time, kept in the session's state so a reload of the mod goes on where it was. */
export type Work = {
  isTurnOn: boolean
  workedMs: number
  tickAt: number
  isWorking: boolean
}

export type Panel = {
  isCompact: boolean
  isDoneCollapsed: boolean
  autoOpenedFor: string
}

/**
 * What progress-desk reads of goal-loop's goal, when that mod is loaded: the bar then says which try of /goal it is,
 * and whether the evaluator checks it now. Only these fields are read; goal-loop's own contract has the rest.
 */
export type GoalView = {
  condition: string
  tries: number
  limit: number | null
  /** 'held': Claude's turn ended while background work ran, so Claude Code holds the check back until it ended. */
  stage: 'working' | 'checking' | 'held' | 'paused' | 'met' | 'failed' | 'cleared'
  isHidden?: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'goal-loop': {
      run: GoalView | null
    }
    'progress-desk': {
      flow: Flow | null
      agents: AgentRun[]
      /** The shell commands this chat runs in the background. */
      commands: BgCommand[]
      panel: Panel
      now: number
      plan: PlanStep[]
      /** The main chat's turn and working time (see Work). */
      work: Work
      /**
       * Inside Le Fluff, where the panel is handed over as drawings instead of opened as a pane:
       * when it was opened, so each opening has its own number; 0 while it is closed.
       */
      shownInLeFluff: number
    }
  }
}
