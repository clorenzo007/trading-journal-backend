import { test } from "node:test";
import assert from "node:assert/strict";
import MonthlyReview from "../src/models/MonthlyReview.js";
import { getMonthlyReview, pickAnswers, saveMonthlyReview } from "../src/controllers/monthlyReviewController.js";

const response = () => ({
  code: 200,
  status(c) { this.code = c; return this; },
  json(b) { this.body = b; return this; },
});

test("pickAnswers keeps only the known questions, as text", () => {
  assert.deepEqual(pickAnswers({ learning: " sí ", life: { $gt: "" }, other: "x" }), {
    learning: "sí", decisions: "", enjoyment: "", life: "[object Object]",
  });
});

test("an invalid month is rejected before touching the database", async () => {
  for (const handler of [getMonthlyReview, saveMonthlyReview]) {
    const res = response();
    await handler({ params: { month: "2026-13" }, user: { _id: "u" }, body: {} }, res);
    assert.equal(res.code, 400);
  }
});

test("saving always targets the logged-in user", async (t) => {
  const call = t.mock.method(MonthlyReview, "findOneAndUpdate", async () => ({}));
  await saveMonthlyReview({ params: { month: "2026-12" }, user: { _id: "u" }, body: { user: "other", answers: {} } }, response());
  assert.deepEqual(call.mock.calls[0].arguments[0], { user: "u", month: "2026-12" });
});
