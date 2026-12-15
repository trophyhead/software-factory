# Rolling it out to a team

> Building the factory is the easy half. The hard half is getting developers to
> trust it enough to use it, and keeping it trustworthy as it changes. This is the
> playbook I'd run as the tech lead who owns it.

## What changes for a developer, and what doesn't

| Stays the same | Changes |
|---|---|
| Tickets come from the same tracker | Accepting a ticket provisions a branch, worktree and database in seconds (8 s in the demo, plus dependency install) |
| The developer decides what gets built | The decision happens in an explicit design conversation, and it's written down |
| A human reviews and merges every change | The PR arrives with tests written first, an independent review, and a factual record |
| Normal tooling still works | The developer can `cd` into the worktree at any point and take over by hand |

The last row matters most. **The factory is never a trap.** Every run is an
ordinary branch in an ordinary worktree. If the agent gets stuck, the developer
takes over by hand: nothing is lost, and the escalation note says where it stopped.

## Phased rollout

| Phase | Who | Scope | Exit criterion |
|---|---|---|---|
| **0. Shadow** (2 wks) | The tech lead | Re-run 10–20 *closed* tickets; compare to what humans shipped | The output is comparable on most tickets. The failure modes are written down |
| **1. Pilot** (4 wks) | 2–3 volunteers | Bugs and small features in one service; `pr.push: true` to a draft PR | Developers would choose it again. No guardrail incident reaches a PR |
| **2. Team default** | Whole team | Any ticket whose design converges in ≤ 6 turns | Metrics stable for a month; policy changes are routine PRs |
| **3. Expand** | Other teams | New services: a policy file + an adapter each | Each team owns its own `factory.policy.yaml` |

Volunteers first, always. A tool forced on skeptics fails on its first bad
output; a tool adopted by the people who wanted it gets the benefit of the doubt
and better bug reports.

## The metrics that run the program

`npm run factory -- metrics` computes these from the run ledgers. No extra
instrumentation is needed.

| Metric | What it tells you | What you do about it |
|---|---|---|
| **Escalation rate**, by stage | Where the factory gives up | High at *design* → tickets are under-specified (a process fix, not an AI fix). High at *code* → the scope is too large, or the codebase needs better AGENTS.md guidance |
| **Design turns** | How much clarification tickets need | Feed the common questions back into the ticket template |
| **Designs rejected at the gate** | Whether the design agent understands the codebase | Improve the design prompt; add architecture notes to AGENTS.md |
| **First-attempt green rate** | Coder quality on well-specified work | Track it across model upgrades before switching the default |
| **Review findings that held up** *(needs the human reviewer's verdict; `factory metrics` counts findings by severity today)* | Whether the reviewer earns its cost | If humans keep dismissing a category, tune it out of the reviewer prompt |
| **Guardrail blocks** | Whether the policy fits the work | Many blocks on one path → either the policy is wrong or tickets need routing elsewhere |
| **Cost per completed run** | Unit economics | Compare to developer-hours saved; adjust model routing |
| **Defects escaping to human review** *(manual tag)* | The quality bar | The number leadership will ask about |

## Governance of the factory itself

- **Policy changes are PRs.** `factory.policy.yaml` is denied to agents. Every
  change to what agents may touch has an author, a reviewer and a reason in the
  history.
- **Prompt changes are PRs too**, and each one should be evaluated before merge
  by re-running a fixed set of past tickets (the "golden set", built from the
  shadow phase) and comparing outcomes and cost. That harness is the first
  thing to build after the pilot starts; it doesn't exist yet. Treat prompts
  like code with a test suite, because they are.
- **Model upgrades are canaried.** Route one stage (usually `pr`, then `review`)
  to the new model, compare the metrics for a week, then expand.
- **One owner, many contributors.** The tech lead owns the pipeline. Any
  developer can propose a policy or prompt change.

## Objections I expect, and the honest answers

**"It will write code I have to rewrite."** Sometimes. The design gate exists
so that happens before code is written, not after. The escalation rate tells us
which kinds of tickets to keep away from it.

**"I'll lose the skill."** The developer still does the design thinking, which is
where the hard part was anyway, and still reviews every line. Routine typing is
what goes away.

**"What if it touches something it shouldn't?"** The agent can't: every file
and command it uses is checked before it runs and again after, against a policy
it can't edit ([GUARDRAILS.md](GUARDRAILS.md)). The honest gap is the code it
writes, which runs on your machine when tests run; moving that into the run's
container is the first production change, and the threat model says so. The demo includes a ticket (SF-103) designed to
tempt it, and the run record shows what happens.

**"What does it cost?"** Every run reports its own cost, and the daily and
per-run caps bound the worst case before a run starts (per developer as git
knows them, on this machine; a shared deployment would key it on the tracker
identity).
