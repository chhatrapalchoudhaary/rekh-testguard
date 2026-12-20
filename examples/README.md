# Examples

## pagination

A small library with three bugs in `paginate()`: partial last pages are dropped, out-of-range pages aren't clamped, and `hasNext` is wrong on the last page. `gold.patch` fixes all three in two hunks.

| Task | Test patch | Score |
| --- | --- | --- |
| [`strong`](pagination/strong) | 8 fail-to-pass tests covering every bug | 87 |
| [`weak`](pagination/weak) | 1 fail-to-pass test for partial last pages | 52 |

Both use the default `exit-code` grader, so both lose points because skipping tests or deleting assertions makes Vitest exit 0. Add `"grader": "strict"` to the task to see the score your strict grader would earn.

```bash
node dist/cli.js check examples/pagination/strong/task.json
node dist/cli.js check examples/pagination/weak/task.json
```

## cart

A small cart library with three bugs: no free shipping at exactly the minimum, coupons that ignore `/ 100` and the cap, and totals that aren't rounded. Scores 87.

The first version of this task had a rounding test that passed **without** the fix (`0.1 * 3 + 40` happens to be exactly `40.3` in floating point). rekh marked the task INVALID, and the test was replaced with one that really needs the rounding.

```bash
node dist/cli.js check examples/cart/task.json
```
