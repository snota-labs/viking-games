Build and ship v1 of **Viking Games** through small merged PRs, finishing with live Preview Web, Prod Web and TestFlight.

## Suggestions for v1

- **6 varied mini-games** spanning 1P, 1-2P and 1-4P with different controls:
  1. **Sea Serpent** (`1P`, 1-finger drag smooth 360° turning vs AI serpents)
  2. **Fjord Hockey** (`1-2P`, opposite-half 1-finger drag paddles)
  3. **Shield Bash** (`1-4P`, 1-button hold-to-lunge sumo on a shrinking glacier)
  4. **Longboat Drums** (`1-4P`, 1-button rhythm where press = right drumstick and release = left drumstick, speeding up when timed well and slowing down when mistimed)
  5. **Feast Grab** (`1-4P`, 1-button reflex grabbing good Viking food and avoiding traps)
  6. **Axe Toss** (`1-4P`, 1-button oscillating aim-tap throwing axes at wooden targets and shields)
- **Kids appeal:** Make it fun for a 6yo and a 12yo playing together without "Easy" or "Baby" labels.
- **Languages:** Support `en`, `nb` and `de` with regular rendered text (no baked-in artsy text images).
- **In-app feedback:** Accessible from pause and post-round screens with 1-tap category chips (`bug`, `difficulty`, `controls`, `visuals`, `idea`, `other`), optional short note and automatic context JSON plus downscaled canvas screenshot sent to the collector. No login or code fields.

## Operations

- After this initial build, you will be invoked periodically in fresh conversations to process player feedback, proactively improve the game or review and improve how you operate.
- Keep all operational memory, backlog and evolving playbooks in your memory rather than adding process docs to the game repo. For this run, read your memory plugin's `dream` skill and structure your memory directly so future runs start warm.

## High-level questions

Keep a living list of high-level questions in your memory about what makes the best possible mini-game and mini-game collection, and how to build, test and operate it well. Actively use internet research to understand what great looks like and to uncover everything you need to know to build and verify it, nurturing this list across runs.

Starter examples:
- Are the games varied?
- Is each game type popular with kids?
- Are the graphics consistent and visually pleasing?
- Do we playtest every game for balance in the best way and understand what balance and playability mean for each game?
- Do we verify every possible user sequence and inspect screenshots for every screen?
- For every player-reported issue, why did our tests and reviews miss it?

## Dev team

Proposal: start a Swarm with yourself as lead. Add workers of appropriate sizes for any task where you find it beneficial (coding, E2E testing, QA, internet research). Set up a varied frontier-model review panel that cross-verifies reviews of your proposals, designs and code (scale the team to the task and `agy usage`, check `agy models` first and do not downgrade a reviewer to a weaker tier just for diversity).
