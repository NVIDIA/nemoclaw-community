<!-- SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved. -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

# Results: routing the final agent between two models

A study of model routing with [NeMo Switchyard](https://github.com/NVIDIA-NeMo/switchyard).
The harness is fixed: the final agent of the optimization run, `cad-r3a`
([final-agent/](../final-agent/)). What changes is which model serves each call.

**In short.** Routing turns the choice between a cheap and a capable model into a dial
between cost and pass rate.

- **On test**, Nemotron 3.5 Super VL alone passes 5 of 8 runs for 75% less than Claude
  Opus 5.5 alone. Stage (Opus until clean build) passes 7 of 8 for 32% less, and Composite
  (capable first) 7 of 8 for 30% less. Stage (Opus on errors) passes 8 of 8, as Opus 5.5 alone
  does, at the same cost with 40% of its calls on Super VL.
- **On val**, Composite (capable first) passes 12 of 12 for 15% less than Opus 5.5 alone, which
  passes 11 of 12. Stage (Opus until clean build) and Stage (Opus on errors) match its
  11 of 12 for 21% and 10% less.

## Setup

| | |
| --- | --- |
| Agent | `cad-r3a`, unchanged on every route |
| Efficient model | Nemotron 3.5 Super VL, $0.15 input / $0.02 cached input / $0.50 output per million tokens |
| Capable model | Claude Opus 5.5, $4.00 input / $0.20 cached input / $5.00 cache write / $20.00 output per million tokens |
| Judge and classifier | Nemotron 3.5 Super VL; the Advisor route's advisor is Claude Opus 5.5 |
| Tasks | val (12 tasks) and test (8 tasks), one run per task, 10 minutes and 3 GiB per run |
| Routes | twelve, defined in [routing/routes.toml](../../routing/routes.toml) |
| Stack | NeMo Switchyard 0.4.0 (`6effede`), NeMo Helix 0.11.1, Harbor 0.28.0 |
| Cost | Every model call in Switchyard's routing log, priced with LiteLLM's public list ([routing/prices.json](../../routing/prices.json)). Judge, classifier and advisor calls are included. |

A run passes when it passes all six checks. [results.json](results.json) has every route
and every run.

## Val

![Runs passing all six checks against cost savings relative to Claude Opus 5.5 alone on val, one point per route](../../assets/routing-val.png)

The charts show the two models alone and the six routes that tell the most; the tables have every route measured.

| Route | Runs passed | Cost per run | Against Opus 5.5 alone | Calls served by Opus 5.5 | Judge or advisor share of cost | Stopped by the time limit |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Super VL alone | 9/12 | $0.034 | 69% less | 0% | | 3 |
| Escalation | 7/12 | $0.041 | 62% less | 0% | 21% | 5 |
| Composite (default) | 11/12 | $0.074 | 31% less | 30% | 2% | 1 |
| Stage (default) | 9/12 | $0.082 | 24% less | 8% | | 2 |
| **Stage (Opus until clean build)** | 11/12 | $0.085 | 21% less | 48% | | 1 |
| **Composite (capable first)** | 12/12 | $0.091 | 15% less | 42% | 2% | 0 |
| **Stage (Opus on errors)** | 11/12 | $0.097 | 10% less | 70% | | 0 |
| **Opus 5.5 alone** | 11/12 | $0.108 | baseline | 100% | | 0 |
| Plan/Execute | 12/12 | $0.114 | 6% more | 98% | | 0 |
| LLM classifier | 12/12 | $0.142 | 32% more | 57% | 12% | 0 |
| Advisor | 9/12 | $0.171 | 58% more | 0% | 79% | 4 |
| Random | 11/12 | $0.176 | 63% more | 50% | | 0 |

Bold marks Opus 5.5 alone and the three routes configured for this agent
([below](#how-the-routes-were-configured)).

## Test

![The same on test](../../assets/routing-test.png)

| Route | Runs passed | Cost per run | Against Opus 5.5 alone | Calls served by Opus 5.5 | Judge or advisor share of cost | Stopped by the time limit |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Super VL alone | 5/8 | $0.037 | 75% less | 0% | | 6 |
| Escalation | 4/8 | $0.053 | 64% less | 0% | 19% | 4 |
| Composite (default) | 4/8 | $0.066 | 55% less | 10% | 2% | 1 |
| Stage (default) | 5/8 | $0.070 | 53% less | 4% | | 0 |
| **Stage (Opus until clean build)** | 7/8 | $0.100 | 32% less | 59% | | 0 |
| **Composite (capable first)** | 7/8 | $0.103 | 30% less | 40% | 1% | 0 |
| Random | 7/8 | $0.125 | 15% less | 46% | | 0 |
| Plan/Execute | 7/8 | $0.141 | 4% less | 100% | | 0 |
| **Stage (Opus on errors)** | 8/8 | $0.145 | 1% less | 60% | | 0 |
| **Opus 5.5 alone** | 8/8 | $0.147 | baseline | 100% | | 0 |
| LLM classifier | 8/8 | $0.156 | 6% more | 57% | 11% | 1 |
| Advisor | 5/8 | $0.238 | 61% more | 0% | 77% | 3 |

Test holds the harder variant of each family and parts at sizes outside the training range.

## Both splits together

| Route | Runs passed | Cost per run | Cost per passed run |
| --- | ---: | ---: | ---: |
| Super VL alone | 14/20 | $0.035 | $0.050 |
| Escalation | 11/20 | $0.046 | $0.083 |
| Composite (default) | 15/20 | $0.071 | $0.095 |
| **Composite (capable first)** | 19/20 | $0.096 | $0.101 |
| **Stage (Opus until clean build)** | 18/20 | $0.091 | $0.101 |
| Stage (default) | 14/20 | $0.077 | $0.110 |
| **Stage (Opus on errors)** | 19/20 | $0.116 | $0.122 |
| **Opus 5.5 alone** | 19/20 | $0.124 | $0.130 |
| Plan/Execute | 19/20 | $0.125 | $0.132 |
| LLM classifier | 20/20 | $0.148 | $0.148 |
| Random | 18/20 | $0.155 | $0.172 |
| Advisor | 14/20 | $0.198 | $0.282 |

Composite (capable first) passes as many runs as Opus 5.5 alone, 19 of 20, for 22% less per
run. Stage (Opus on errors) does the same for 6% less. The LLM classifier is the only route
that passes all 20.

## How the routes were configured

Nine routes use Switchyard's strategies as they come. Three were configured for this agent,
following Switchyard's
[tuning guide](https://github.com/NVIDIA-NeMo/Switchyard/blob/main/docs/tuning/index.md),
after the default routes had been measured and using their results.

Stage decides which model serves a call from the agent's recent tool results: clean
building steps point to the efficient model, errors and stalls to the capable one. The
agent builds through one shell tool, `execute`, which is not in Stage's built-in
vocabulary. So the default route saw neither progress nor errors, and stayed on Super VL.
A `tool_semantics` table tells Stage what the agent's tools do:

```toml
[routes.opus-until-clean.tool_semantics]
mutate = ["execute", "edit_file"]
plan = ["write_todos"]
```

A clean `execute` then counts as a build step, and one that ends in an error counts as an
error.

- **Stage (Opus until clean build)**, `opus-until-clean`: the `capable_first` picker,
  `confidence_threshold = 0.85`, a window of three tool results and `efficient_sticky`.
  Opus 5.5 serves the run until the recent tool results are clean build steps, then
  Super VL takes over for good.
- **Stage (Opus on errors)**, `opus-on-errors`: the same hand-over, not sticky, with
  `hold_turns = 2`. An error in the window brings Opus 5.5 back until the steps are clean
  again.
- **Composite (capable first)**, `opus-first`: Composite with the `capable_first` picker and
  `efficient_sticky` on the profile its judge would use for an easy task, so every run
  opens on Opus 5.5 and hands over to Super VL once.

## What each default route did

- **Stage (default)** kept almost every call on Super VL (8% on Opus 5.5 on val, 4% on
  test) and passed as many runs as Super VL alone.
- **Plan/Execute** sent 98% to 100% of its calls to Opus 5.5, and scores and costs about
  as Opus 5.5 alone.
- **LLM classifier** passes every run on both splits (12 of 12 and 8 of 8) at a premium:
  a Super VL classifier call before each model call is 11% to 12% of its cost.
- **Escalation** stayed on Super VL in all 20 runs: its judge, Super VL, accepted Super
  VL's answers. The judge's calls are about a fifth of the cost and take time, so 9 runs
  reached the time limit.
- **Composite (default)** lets a judge decide, per run, whether to start on Opus 5.5.
  The judge sees only the task prompt, which is the same for every part. It started 8 of
  12 val runs on Opus 5.5 and 3 of 8 test runs, and the pass counts followed (11 of 12 and
  4 of 8).
- **Advisor** runs on Super VL and asks Opus 5.5 for a review. Each review sends the whole
  history, about 33,000 tokens, to Opus 5.5 with almost nothing cached, so the reviews are
  77% to 79% of the cost.
- **Random** is the control: half the calls on each model, switching all the time. It
  passes 18 of 20 and is the most expensive route on val.

## What drives cost when models are mixed

1. **A model that takes over mid-run pays for the history again.** Opus 5.5 alone reads
   93% of its prompt tokens from cache, at $0.20 per million. History it has not seen is
   written to cache at $5 per million, 25 times the read price. Cache writes are 7% of
   Opus 5.5's prompt tokens when it runs alone, 9% to 11% in the three configured routes,
   and 24% in Random, where they are over half the cost.
2. **One hand-over in one direction is cheap.** When Opus 5.5 opens the run and Super VL
   takes over, Opus 5.5 never has to catch up, and Super VL's catching up is priced at
   Super VL's rates. That is why the configured routes save money and Random does not.
3. **Super VL writes long.** It writes about 3,000 output tokens per call, over 90% of
   them reasoning, against about 600 for Opus 5.5. That makes its calls slow, and the
   history longer for whichever model reads it next.
4. **Super VL fails by the clock, not by being wrong.** Alone, 9 of its 20 runs stopped at
   the 10-minute limit. The configured routes give the first build to Opus 5.5, and
   between them one run of 60 reached the limit.

## Run the study

From the example root, with Helix running and Switchyard's server built
([Prerequisites](../../README.md#prerequisites)): every route on val and test with the
final agent, one run per task, then priced and plotted.

```bash
switchyard-server --config routing/routes.toml --host 127.0.0.1 --port 4000 \
  --routing-log-file experiments/<study>/routing.jsonl &
uv run --with aiohttp python routing/keepalive.py &
SPLITS="val test" RUNS=1 routing/run.sh results/final-agent experiments/<study> \
  super capable random auto plan-execute task escalation composite advisor \
  opus-first opus-until-clean opus-on-errors
python3 routing/analyze.py experiments/<study>            # writes experiments/<study>/results.json
uv run --with matplotlib python routing/plot.py experiments/<study> val
uv run --with matplotlib python routing/plot.py experiments/<study> test
```

`run.sh` points the agent at the router and sends one session ID per run, and runs again
any run lost to the gateway. `analyze.py` joins each run to its model calls in
Switchyard's routing log and prices them, a judge's or advisor's calls included.
`plot.py` draws the charts in the form of Switchyard's
[benchmarks](https://github.com/NVIDIA-NeMo/Switchyard/blob/main/docs/benchmarks.md) and
prints the results table. The charts here were drawn from [results.json](results.json)
with `routing/plot.py results/routing val` and `test`.

If you use a custom Switchyard configuration, set `ROUTES` to the same file you pass
to `switchyard-server --config`. Use an absolute path or a path from the example root.
Make sure both target IDs have entries in [prices.json](../../routing/prices.json)
before analysis. The runner follows symlinks and stops if it cannot read the target IDs.
It saves a checksum and the two target model IDs in `<study>/study`. Analysis uses
these saved IDs even if you later change the file.

Start a new study directory when the agent, evaluation, routes or run count changes.
For older studies without saved model IDs, set `ROUTES` to the original file before
running `analyze.py`. It defaults to `routing/routes.toml`. Use a fresh directory
for new runs.

## What to try next

- **Hand over on the agent's own check.** The configured routes hand over on clean build
  steps. Handing over when the agent's check of the saved model passes would tie the
  switch to the result.
- **Shorter reasoning for the efficient tier.** No call-level setting reduced Super VL's
  reasoning through the gateway used here. With shorter reasoning, or a longer time limit,
  the efficient tier would finish more runs.
- **More runs per task**, to separate routes that are one run apart.
- **Harness and routing together.** The agent was built for Super VL alone. Running the
  optimization loop with a route as the agent's model would let it find changes that suit
  the mix.

## Limits of this study

- **One run per task.** A difference of one run between two routes is within what the same
  agent varies by.
- **The three configured routes were set after seeing the other routes' results**, on the
  same tasks, so their numbers are tuned, not held out.
- **List prices, not a bill.** The provider behind your gateway may charge differently,
  and cached-token prices vary by provider.
- **Gateway losses.** Runs lost to the model gateway were run again, not graded.
