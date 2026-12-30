import { expect, test } from "bun:test";
import type { UsageGroup } from "@/api/usage";
import { layers, lineOf } from "./used-logic";

test("the chart shows the largest groups and the rest, a line the bar that is pointed at", () => {
  const group = (n: number): UsageGroup => ({ requests: 3, failed: 0, refused: 0, input_tokens: 2 * n, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, other_tokens: 0, unpriced_requests: 1, cost_usd: "3", series: { input_tokens: [n, n], requests: [1, 2], unpriced_requests: [1, 0], cost_usd: ["0", "3"] as never } });
  const groups = [group(3), group(2), group(1)];
  expect(layers({ groups, series: { input_tokens: [6, 6] } }, 2)).toEqual([[3, 3], [2, 2], [1, 1]]);
  expect(layers({ groups, series: { input_tokens: [6, 6] } })).toEqual([[3, 3], [2, 2], [1, 1]]);
  expect(lineOf(groups[0]!, null)).toEqual({ requests: 3, tokens: 6, cost: "3" });
  expect(lineOf(groups[0]!, 0)).toEqual({ requests: 1, tokens: 3, cost: undefined });
  expect(lineOf(groups[0]!, 1)).toEqual({ requests: 2, tokens: 3, cost: "3" });
});
