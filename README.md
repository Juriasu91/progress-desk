# progress-desk

A mod for Claude Code:

- **Progress bar above the prompt** that follows the chat's to-do list, in every chat. A new message from you takes the old list off the bar, until the chat sends the list for that message. While the chat still works after its last step, the bar says Finishing; Done comes when its answer is done. In the desktop app the bar follows the desktop's own to-do list. Inside the step in front the bar moves on with the time the chat works on it, guessed from its earlier steps; the step fills at its tick. As soon as the chat starts on a message, the bar shows the message's first words and moves, until the chat sends its list; a request without a list is Done with its answer. Inside Le Fluff the bar, as drawn, also goes to the card of a helper chat and to the page for the phone.
- **`/goal`**: when `/goal` starts the work, the bar's title is the goal itself ("Goal: …"), not Claude Code's own wrapping of it. Claude gives the number of the try with its list, and is reminded when it stood still for long. With the mod goal-loop on, the bar also says which try of the goal it is ("Try 2/5"), fills by the tries the goal allows while the chat sent no list (with a list, the try stands before the list's count: "Try 2/5 · Tasks 1/3"), says "Checking goal" while the evaluator looks, and ends with "Goal met" or "Goal not met" in place of Done.
- **Live agents panel** (`/desk`) showing what each subagent is doing, and a card for each shell command the chat runs in the background (running, done, failed with its exit code, or stopped). It opens by itself when the first subagent, background command or helper chat starts, and once nothing in it runs any more it closes by itself after 15 seconds (the setting below); the next one opens it again. A panel you opened yourself to look at what finished stays open.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install progress-desk --marketplace Juriasu91/progress-desk
```

Answer `y` to add the marketplace, then press Enter to install for your user (all sessions).

From a shell:

```
claude plugin install progress-desk --marketplace Juriasu91/progress-desk
```

In the Claude desktop app (where `/plugin` does not run): click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `Juriasu91/progress-desk`, then **Add plugin**.

## Settings

Asked when you install:

| Setting | Options | Default |
| --- | --- | --- |
| Panel language | `auto` (follows Claude Code's language, then the system locale), `en`, `ru`, `he` | `auto` |
| Open the agents panel | `any` (once per chat when a subagent starts), `never` (only with `/desk`) | `any` |
| Close the agents panel after (seconds) | once nothing runs in it any more; `0` keeps it open | `15` |

## License

MIT
