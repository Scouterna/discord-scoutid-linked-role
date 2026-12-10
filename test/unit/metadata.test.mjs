/**
 * `isCurrent`: whether the connection Discord already holds says what a push
 * would. The linking callback skips its push on a yes, so a wrong yes leaves a
 * member without `verified` and without the Scout role.
 */
import test from "node:test";
import assert from "node:assert/strict";

process.env.DOTENV_CONFIG_QUIET = "true";
process.env.TABLE_CONNECTION_STRING =
  "DefaultEndpointsProtocol=https;AccountName=unittest;AccountKey=dGVzdA==;EndpointSuffix=core.windows.net";
process.env.TABLE_NAME = "unittest";
process.env.SCOUTNET_SCOUT_ROLE = "scout";

const { isCurrent } = await import("../../src/metadata.js");

const PUSH = { verified: true, scoutid: "3259703" };

test("Discord's string form of the same values is current", () => {
  const held = {
    platform_username: "Sandra Gauffin",
    metadata: { verified: "1", scoutid: "3259703" },
  };
  assert.equal(isCurrent(held, PUSH, "Sandra Gauffin"), true);
});

test("a missing connection or a missing key is not current", () => {
  // Disconnecting the app clears the metadata; that is the case the read exists
  // to catch, because the Scout role hangs on `verified`.
  assert.equal(isCurrent(null, PUSH, "Sandra Gauffin"), false);
  assert.equal(isCurrent({}, PUSH, "Sandra Gauffin"), false);
  assert.equal(
    isCurrent(
      { platform_username: "Sandra Gauffin", metadata: { scoutid: "3259703" } },
      PUSH,
      "Sandra Gauffin",
    ),
    false,
  );
  assert.equal(
    isCurrent(
      {
        platform_username: "Sandra Gauffin",
        metadata: { verified: "0", scoutid: "3259703" },
      },
      PUSH,
      "Sandra Gauffin",
    ),
    false,
  );
});

test("another ScoutID or another name is pushed", () => {
  const held = {
    platform_username: "Sandra Gauffin",
    metadata: { verified: "1", scoutid: "1111111" },
  };
  assert.equal(isCurrent(held, PUSH, "Sandra Gauffin"), false);
  assert.equal(
    isCurrent(
      { ...held, metadata: { verified: "1", scoutid: "3259703" } },
      PUSH,
      "Sandra Gauffin-Ek",
    ),
    false,
  );
});

test("an empty name to push does not count as a change", () => {
  // Empty means ScoutNet could not be asked; pushing it would only clear the
  // name on the connection card.
  const held = {
    platform_username: "Sandra Gauffin",
    metadata: { verified: "1", scoutid: "3259703" },
  };
  assert.equal(isCurrent(held, PUSH, ""), true);
});
