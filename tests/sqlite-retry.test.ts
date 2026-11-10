import { strict as assert } from "node:assert";
import { test } from "node:test";
import { retryBusy } from "../src/core/sqlite-retry";

test("retries a transient SQLite lock and returns the committed result", async () => {
  let attempts = 0;
  const result = await retryBusy(async () => {
    if (++attempts < 3) throw new Error("Error code 5: database is locked");
    return "saved";
  });
  assert.equal(result, "saved");
  assert.equal(attempts, 3);
});

test("does not retry unrelated database errors", async () => {
  let attempts = 0;
  await assert.rejects(
    retryBusy(async () => {
      attempts++;
      throw new Error("constraint failed");
    }),
    /constraint failed/,
  );
  assert.equal(attempts, 1);
});
