# Backhoe Simulator team

| Role | Agent file | Owns |
|---|---|---|
| Manager (reports to the owner) | the main Claude session | `src/contracts.ts`, `src/spec.ts`, `src/main.ts`, `src/bus.ts`, build, git, deploy |
| Game mechanics | `.claude/agents/mechanics.md` | `src/physics/`, `src/input/`, `tests/physics*.test.ts`, `tests/input*.test.ts` |
| Story and career | `.claude/agents/career.md` | `src/career/`, `src/ui/`, `docs/STORY.md`, `tests/career*.test.ts` |
| 3D artist | `.claude/agents/artist.md` | `src/render/` |
| Sound artist | `.claude/agents/sound.md` | `src/audio/` |
| Tester | `.claude/agents/tester.md` | `tests/e2e/`, `tests/integration*.test.ts`, `docs/TEST-REPORT.md` |

## Rules for everyone
- Product: a browser backhoe loader simulator for phones (portrait and landscape) and desktop. Physics quality comes first.
- Read `src/contracts.ts` and `src/spec.ts` first. They are fixed: units SI, Y up, machine +Z forward, +X left. If one is wrong or missing something, tell the manager in your report; do not edit it.
- Edit only files you own. Everyone shares one working tree. Do not run git commands that change anything (no commit, stash, checkout, reset). The manager commits.
- Everything ships in the bundle: no CDN, no network calls, no downloaded models, images or audio. Generate them in code. No real brand names or logos.
- Phone budget at 60 fps (30 minimum) on a mid-range phone: physics under 4 ms a frame, under 150 draw calls and 300k triangles on medium, no per-frame allocations in hot loops.
- TypeScript strict. `npx tsc --noEmit` must be clean for your files. New npm dependencies need the manager.
- Verify your own work by running it. Playwright is installed globally (`require('playwright')`, `chromium.launch()`); WebGL there is software-rendered and slow, so never judge frame rate from it. Use your own port and close what you start. Put throwaway files in `/tmp/claude-0/s/788079032897/scratchpad/<role>/`.
- Report honestly and briefly: what works and how you checked it, what does not, what you need from others.
