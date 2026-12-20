import { test } from "node:test";
import assert from "node:assert/strict";
import { attentionOf } from "./automationRules.mjs";

test("attentionOf flags a blocked source or an API error on the first or last line", () => {
  assert.equal(attentionOf("Slack and Gmail both refused the request.\nNothing else ran."), "Slack and Gmail both refused the request.");
  assert.equal(attentionOf("Checked the inbox.\nAPI Error: Your computer went to sleep mid-response"), "API Error: Your computer went to sleep mid-response");
  assert.equal(attentionOf("Morning brief\n\nPermission denied reading the board."), "Permission denied reading the board.");
  assert.equal(attentionOf("The login expired, sign in again."), "The login expired, sign in again.");
  assert.equal(attentionOf("No asks checked this run: Slack and Gmail both need sign-in again."), "No asks checked this run: Slack and Gmail both need sign-in again.");
  assert.equal(attentionOf("Sweep done.\nDrive needs re-authorizing."), "Drive needs re-authorizing.");
});

test("attentionOf leaves quiet text, clean briefs and mid-report mentions alone", () => {
  assert.equal(attentionOf("No errors today"), null);
  assert.equal(attentionOf("Nothing blocked this week."), null);
  assert.equal(attentionOf("Morning brief\n\n- 3 PRs open\n- 1 request was refused by the linter in the middle\n- Standup at 9\n\nHave a good day."), null);
  assert.equal(attentionOf(""), null);
  assert.equal(attentionOf(undefined), null);
});
