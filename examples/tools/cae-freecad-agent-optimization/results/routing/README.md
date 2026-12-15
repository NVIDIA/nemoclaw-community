<!-- SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved. -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

# Results: routing the final agent between two models

A study of model routing with [NeMo Switchyard](https://github.com/NVIDIA-NeMo/switchyard),
run on 15 December 2026. The harness is fixed: the final agent of run `21nov-v1`, `cad-r3a`
([final-agent/](../final-agent/)). What changes is which model serves each call.

**In short.** No route gave Claude Opus 5.5's pass rate for less than Opus 5.5 costs alone,
once measured on the test set. Two routes did on val, and one of them was tuned after seeing
the results. The routes that kept the pass rate on test cost 17% to 44% more than Opus 5.5
alone. Nemotron 3.5 Super VL alone is still the cheapest way to a passing run, at about half
the cost per passed run of the next route, but it passes far fewer runs.

## Setup

| | |
| --- | --- |
| Agent | `cad-r3a`, unchanged on every route |
| Efficient model | Nemotron 3.5 Super VL, $0.15 input / $0.02 cached input / $0.50 output per million tokens |
| Capable model | Claude Opus 5.5, $4.00 input / $0.20 cached input / $5.00 cache write / $20.00 output per million tokens |
| Judge and classifier | Nemotron 3.5 Super VL; the Advisor route's advisor is Claude Opus 5.5 |
| Tasks | val (12 tasks) and test (12 tasks), one run per task, 10 minutes and 3 GiB per run |
| Routes | ten, defined in [routing/routes.toml](../../routing/routes.toml) |
| Stack | NeMo Switchyard 0.4.0 (`6effede`), NeMo Helix 0.11.1, Harbor 0.28.0 |
| Cost | Every model call in Switchyard's routing log, priced with LiteLLM's public list ([routing/prices.json](../../routing/prices.json)). Judge, classifier and advisor calls are included. |

A run passes when it passes all six checks. Runs lost to the model gateway were run again
until every route had 12 graded runs per split. [results.json](results.json) has every
route and every run; the charts are drawn from it:

```bash
python3 routing/analyze.py experiments/<study>            # writes results.json
uv run --with matplotlib --with adjustText python routing/plot.py results/routing val
```

## Val

![Runs passing all six checks against cost savings relative to Claude Opus 5.5 alone on val, one point per route](../../assets/routing-val.png)

| Route | Runs passed | Cost per run | Against Opus 5.5 alone | Calls served by Opus 5.5 | Judge or advisor share of cost | Stopped by the time limit |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Super VL alone | 9/12 | $0.034 | 69% less | 0% | | 3 |
| Escalation | 7/12 | $0.041 | 62% less | 0% | 21% | 5 |
| Composite | 11/12 | $0.074 | 31% less | 30% | 2% | 1 |
| Stage | 9/12 | $0.082 | 24% less | 8% | | 2 |
| Opus first (added after the first nine) | 12/12 | $0.091 | 15% less | 42% | 2% | 0 |
| **Opus 5.5 alone** | 11/12 | $0.108 | baseline | 100% | | 0 |
| Plan/Execute | 12/12 | $0.114 | 6% more | 98% | | 0 |
| LLM classifier | 12/12 | $0.142 | 32% more | 57% | 12% | 0 |
| Advisor | 9/12 | $0.171 | 58% more | 0% | 79% | 4 |
| Random | 11/12 | $0.176 | 63% more | 50% | | 0 |

## Test

![The same on test](../../assets/routing-test.png)

| Route | Runs passed | Cost per run | Against Opus 5.5 alone | Calls served by Opus 5.5 | Judge or advisor share of cost | Stopped by the time limit |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Super VL alone | 5/12 | $0.042 | 78% less | 0% | | 9 |
| Stage | 5/12 | $0.069 | 64% less | 3% | | 3 |
| Composite | 4/12 | $0.102 | 47% less | 16% | 1% | 4 |
| Escalation | 5/12 | $0.158 | 17% less | 7% | 9% | 6 |
| Opus first | 7/12 | $0.166 | 13% less | 41% | 1% | 1 |
| Advisor | 5/12 | $0.189 | 1% less | 0% | 65% | 7 |
| **Opus 5.5 alone** | 10/12 | $0.192 | baseline | 100% | | 0 |
| Plan/Execute | 9/12 | $0.224 | 17% more | 100% | | 0 |
| LLM classifier | 10/12 | $0.232 | 21% more | 67% | 8% | 3 |
| Random | 9/12 | $0.275 | 44% more | 47% | | 2 |

Test is harder than val: it has two families the loop never trained on (swept and
hand-made parts). No route passed a hand-made part. The swept parts passed only where
Opus 5.5 stayed in the run to the end (Opus 5.5 alone, Plan/Execute, LLM classifier,
Random), and once under Escalation, in the one passing run that escalated.

## Both splits together

| Route | Runs passed | Cost per run | Cost per passed run |
| --- | ---: | ---: | ---: |
| Super VL alone | 14/24 | $0.038 | $0.065 |
| Stage | 14/24 | $0.075 | $0.129 |
| Composite | 15/24 | $0.088 | $0.141 |
| Opus first | 19/24 | $0.129 | $0.163 |
| **Opus 5.5 alone** | 21/24 | $0.150 | $0.171 |
| Plan/Execute | 21/24 | $0.169 | $0.193 |
| Escalation | 12/24 | $0.100 | $0.200 |
| LLM classifier | 22/24 | $0.187 | $0.204 |
| Random | 20/24 | $0.225 | $0.270 |
| Advisor | 14/24 | $0.180 | $0.308 |

## What the routes did

- **Stage** (`auto`) kept almost every call on Super VL (8% on Opus 5.5 on val, 3% on
  test) and scored as Super VL alone at twice its cost.
- **Plan/Execute** sent 98% to 100% of calls to Opus 5.5. It is Opus 5.5 alone with a
  planning prompt added.
- **LLM classifier** (`task`) is the only route that matched Opus 5.5's passes on both
  splits. It paid for that with a Super VL classifier call before each model call (8% to
  12% of cost) and with the cost of switching models inside a run (below).
- **Escalation** almost never escalated. Its judge, Super VL, accepted Super VL's answers
  in 22 of 24 runs, so the route is Super VL alone plus a judge that takes time: 11 runs
  hit the time limit. The two runs that did escalate cost $0.47 and $0.85 (the most
  expensive run of the study), because Opus 5.5 took over a long history late.
- **Composite** lets a judge pick, per run, whether to start on Opus 5.5. The judge sees
  only the task prompt, which is the same for every part, so it cannot tell an easy part
  from a hard one. It started 8 of 12 val runs on Opus 5.5 and 5 of 12 test runs, and the
  pass counts followed (11/12 and 4/12).
- **Advisor** runs on Super VL and asks Opus 5.5 for a review. Each review sends the whole
  history to Opus 5.5 with nothing cached (99% of those prompt tokens are cache writes),
  so the reviews are 65% to 79% of the cost, and the runs still stop at the time limit as
  often as Super VL alone.
- **Opus first** is Composite with the judge's choice removed: every run opens on Opus 5.5
  and hands over to Super VL once, for good, after the first four calls. Easy runs finish
  inside those four calls. It passed 12/12 on val for 15% less than Opus 5.5 alone, and
  7/12 on test for 13% less.

## Why mixing models costs more than expected here

1. **A switch pays for the history again.** Opus 5.5 alone reads 93% of its prompt tokens
   from cache at $0.20 per million. When Opus 5.5 takes over from Super VL mid-run, the
   history is new to it and is written to cache at $5 per million, 25 times the read
   price. Cache writes are 7% of Opus 5.5's prompt tokens when it runs alone and 13% to
   24% in the mixed routes; they are 22% of the cost of Opus 5.5 alone and 44% of Random's.
2. **Super VL's history is longer.** Super VL writes about 3,400 output tokens per call,
   93% of them reasoning, against about 700 for Opus 5.5. An Opus 5.5 call carries 12,600
   prompt tokens on average when it runs alone and 23,700 in Random.
3. **The price gap per run is small.** Opus 5.5 alone needs fewer and shorter calls, so
   a run costs $0.11 to $0.19 against $0.03 to $0.04 on Super VL. That leaves a few cents
   per run for a router to save, and a judge or a single late switch uses them up.
4. **Super VL fails by running out of time, not by being wrong.** 12 of its 24 runs
   stopped at the 10-minute limit. Its long calls (90th percentile 72 to 89 seconds,
   against 22 to 27 for Opus 5.5) are what a route inherits when it hands over to it.

## What to try next

- **One switch per run, in one direction.** Opus first is the cheapest route that kept
  val's pass rate, and it switches once. A hand-over point set by what the run has done
  (a saved, checked model) instead of a call count is the obvious next step.
- **An objective escalation signal.** Escalating on a failed check, or on time used,
  instead of a judge's opinion of the answer.
- **A shorter-reasoning efficient tier.** No call-level setting reduced Super VL's
  reasoning through the gateway used here (`chat_template_kwargs.enable_thinking` had no
  effect; `reasoning`, `reasoning_budget` and `max_thinking_tokens` were rejected). With
  reasoning under control, or a longer time limit, the efficient tier would fail less by
  the clock.
- **Harness and routing together.** The agent was built for Super VL alone. Running the
  loop with a route as the agent's model would let it find changes that suit the mix.

## Limits of this study

- **One run per task, 12 tasks per split.** A difference of one or two runs between two
  routes is within what the same agent varies by. Read the tables for the large effects.
- **Opus first is not a held-out result.** It was added after the nine other routes had
  been measured on val and test, so its design had seen both.
- **List prices, not a bill.** Super VL's price is LiteLLM's listing for it; the provider
  behind your gateway may charge differently, and cached-token prices vary by provider.
- **Gateway losses.** Escalation on test lost 8 of its 12 runs to the gateway on the
  first pass and Advisor needed two retries; the lost runs were run again, not graded.
- **Val had been seen by the loop** that built the agent; test had been read once before.
