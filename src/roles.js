import config from "./config.js";
import * as scoutnet from "./scoutnet.js";
import * as discord from "./discord.js";
import * as storage from "./storage.js";
import * as metadata from "./metadata.js";
import {
  UNVERIFIED_ROLE,
  fitNickname,
  roleMapOf,
  displayName,
  guildNick,
  stripNickSuffix,
  divisionRoleName,
  withDivision,
  managedRoleNames,
  divisionPatterns,
  changedAnything,
} from "./guild.js";

/**
 * What roles a member should have, and the writes that get them there. In layers:
 * the Scout marker, the event role, a flat category marker, a division role —
 * plus a nickname of the ScoutNet name and a per-category suffix, so "Anna
 * Andersson" becomes "Anna Andersson (AL12)".
 */

/**
 * The member's fee category and division. `null` means not a live participant;
 * a **throw** means ScoutNet could not be asked — see `getDesiredRoles`.
 *
 * `participants` is a list the caller already holds, looked up instead of
 * fetched — so a caller that has one cannot meet an outage halfway through.
 */
async function getParticipantInfo(scoutnetMemberId, participants) {
  if (!config.SCOUTNET_EVENT_ID) return null;

  const participant = participants
    ? (participants[String(scoutnetMemberId)] ?? null)
    : await scoutnet.getParticipant(scoutnetMemberId);
  if (!participant || scoutnet.isCancelled(participant)) return null;

  const category =
    participant.fee_id != null
      ? config.SCOUTNET_FEE_ROLES?.[String(participant.fee_id)]
      : null;
  const divConfig = category
    ? config.SCOUTNET_DIVISION_ROLES?.[category]
    : null;

  return {
    category,
    division: divConfig
      ? participant.questions?.[divConfig.questionId] || null
      : null,
  };
}

/**
 * Which roles this member should hold. **Throws when ScoutNet cannot be
 * reached**: an answer without the event role *means* "take the event, category
 * and division roles away", so a lenient answer during an outage disarms
 * everyone. `allowIncomplete: true` opts back into leniency and is only for the
 * linking flow, which exclusively *adds* roles.
 */
export async function getDesiredRoles(
  scoutnetMemberId,
  { allowIncomplete = false, participants = null } = {},
) {
  const roles = [config.SCOUTNET_SCOUT_ROLE];

  try {
    const info = await getParticipantInfo(scoutnetMemberId, participants);
    if (!info) return roles;

    roles.push(config.SCOUTNET_EVENT_ROLE);
    if (info.category) {
      roles.push(...(config.SCOUTNET_CATEGORY_ROLES?.[info.category] ?? []));

      const divConfig = config.SCOUTNET_DIVISION_ROLES?.[info.category];
      roles.push(
        divConfig
          ? divisionRoleName(divConfig, info.division, info.category)
          : info.category,
      );
    }
  } catch (e) {
    if (!allowIncomplete) throw e;
    console.error("Error fetching ScoutNet data for a member:", e.message);
    // Discard the partial answer: half a wish list is indistinguishable from a
    // complete one to the caller.
    return [config.SCOUTNET_SCOUT_ROLE];
  }

  // A flat category role can also be the same category's pending role, so it
  // can be asked for twice. The sync adds per entry.
  return [...new Set(roles)];
}

/**
 * The nickname suffix for this member — " (CMT)", " (AL12)", " (03)" — or "".
 *
 * Throws on a ScoutNet failure for the same reason as `getDesiredRoles`: an
 * empty suffix is a real instruction to rename someone, not a shrug.
 */
export async function getNicknameSuffix(
  scoutnetMemberId,
  { allowIncomplete = false, participants = null } = {},
) {
  if (!config.SCOUTNET_NICKNAME_SUFFIXES) return "";

  try {
    const info = await getParticipantInfo(scoutnetMemberId, participants);
    if (!info?.category) return "";

    const suffix = config.SCOUTNET_NICKNAME_SUFFIXES[info.category];
    if (!suffix) return "";
    if (info.division && suffix.withDiv) {
      return ` (${withDivision(suffix.withDiv, info.division, info.category)})`;
    }
    return suffix.withoutDiv ? ` (${suffix.withoutDiv})` : "";
  } catch (e) {
    if (!allowIncomplete) throw e;
    console.error("Error getting nickname suffix for a member:", e.message);
    return "";
  }
}

/**
 * The outage answer from `explainMissingRoles`, exported so the linking page can
 * tell it apart from an absence without matching on the wording.
 */
export const SCOUTNET_UNREACHABLE =
  "kunde inte nå ScoutNet — rollerna kommer vid nästa synk";

/**
 * Why is there nothing to give this member? A short clause, or **null** when
 * there is nothing to explain. **Never throws** — it explains a linking and must
 * not be able to fail one — and an outage is reported *as an outage*: the
 * linking path asks with `allowIncomplete`, so this is the only place that can
 * still tell "not registered" from "could not ask".
 */
export async function explainMissingRoles(scoutnetMemberId) {
  if (!config.SCOUTNET_EVENT_ID) return "eventroller är avstängda";

  let participant;
  try {
    participant = await scoutnet.getParticipant(scoutnetMemberId);
  } catch (e) {
    console.error(
      "Could not explain the empty role set for a member:",
      e.message,
    );
    // Without `e.message`: this string goes to a Discord channel, and ScoutNet's
    // API key travels in the query string of the call that just failed.
    return SCOUTNET_UNREACHABLE;
  }

  if (!participant) return "inte anmäld i eventet";
  if (scoutnet.isCancelled(participant)) {
    return `avbokad anmälan (${scoutnet.cancelledLabel(participant)})`;
  }
  if (participant.fee_id == null) {
    return "anmäld utan avgiftskategori — obekräftad anmälan?";
  }
  if (!config.SCOUTNET_FEE_ROLES?.[String(participant.fee_id)]) {
    return `fee_id ${participant.fee_id} saknar mappning i SCOUTNET_FEE_ROLES`;
  }
  return null;
}

/**
 * Which writes would bring the member's roles in line with `desired`: `{ role,
 * name }` pairs to add and to remove, where `name` is the configured spelling
 * for a configured role and the guild's for a division role. Pure — the sync performs it and the audit's drift
 * category reports it, so there is one answer to "what would change".
 *
 * Removal has two halves: static managed names match exactly, division roles
 * match the configured **pattern** (`divisionPattern`), since the guild holds one
 * role per division and the config names only the pattern. Managed roles are
 * skipped on both sides — Discord owns the Scout linked role.
 */
export function planRoles({
  roleMap,
  currentRoleIds,
  desired,
  patterns = divisionPatterns(),
}) {
  const desiredSet = new Set(desired.map((r) => r.toLowerCase()));
  const toAdd = [];
  const toRemove = new Map();

  for (const name of desired) {
    const role = roleMap.get(name.toLowerCase());
    if (role && !role.managed && !currentRoleIds.has(role.id)) {
      toAdd.push({ role, name });
    }
  }

  for (const name of managedRoleNames({ includeUnverified: true })) {
    const role = roleMap.get(name.toLowerCase());
    if (
      role &&
      !role.managed &&
      currentRoleIds.has(role.id) &&
      !desiredSet.has(name.toLowerCase())
    ) {
      toRemove.set(role.id, { role, name });
    }
  }

  for (const { pattern } of patterns) {
    for (const [name, role] of roleMap) {
      if (
        pattern.test(name) &&
        currentRoleIds.has(role.id) &&
        !desiredSet.has(name) &&
        !toRemove.has(role.id)
      ) {
        toRemove.set(role.id, { role, name: role.name });
      }
    }
  }

  return { toAdd, toRemove: [...toRemove.values()] };
}

/**
 * Perform `planRoles`. Returns the names that actually moved. A failed single
 * write is logged, not thrown: a 403 from the role hierarchy on one role must not
 * abandon the rest.
 */
async function applyRoles(
  guildId,
  userId,
  { roleMap, currentRoleIds, desired, dryRun },
) {
  const added = [];
  const removed = [];

  const write = async (verb, { role, name }, into) => {
    const call =
      verb === "add" ? discord.addRoleToUser : discord.removeRoleFromUser;
    try {
      if (!dryRun) await call(guildId, userId, role.id);
      into.push(name);
    } catch (e) {
      console.error(
        `Failed to ${verb} role "${name}" (${role.id}) for user ${userId}: ${e.message}${discord.hintSuffix(e.status)}`,
      );
    }
  };

  const { toAdd, toRemove } = planRoles({ roleMap, currentRoleIds, desired });
  for (const w of toAdd) await write("add", w, added);
  for (const w of toRemove) await write("remove", w, removed);

  return { added, removed };
}

/**
 * Rename to `baseName + suffix`, truncated to Discord's limit. Returns the new
 * nickname, or null when it already matches. With no `baseName` the current
 * nickname minus its "(…)" suffix is the base, so a member being stripped keeps
 * their name and loses only the category hint.
 */
async function applyNickname(
  guildId,
  userId,
  member,
  baseName,
  suffix,
  dryRun,
) {
  const currentNick = guildNick(member);
  const base = baseName || stripNickSuffix(currentNick);
  if (!base) return null;

  const newNick = fitNickname(base, suffix);
  if (newNick === currentNick) return null;
  if (!dryRun) {
    await discord.updateGuildMemberNickname(guildId, userId, newNick);
  }
  return newNick;
}

/**
 * Is this member verified? **Two independent proofs, either one enough**: the
 * Scout role (Discord's own connection-gated answer, checked first because it is
 * free) or a live OAuth grant (the same fact from the other side, covering
 * members Discord will not re-grant the role to without another click on Link).
 * `{ error }` on `unknown` — acting on "could not ask" would let a Discord
 * outage strip the whole server.
 */
async function checkVerified(discordUserId, roleMap, currentRoleIds) {
  const scoutRole = roleMap.get(config.SCOUTNET_SCOUT_ROLE.toLowerCase());
  if (scoutRole && currentRoleIds.has(scoutRole.id)) return { ok: true };

  const connection = await metadata.verifyConnection(discordUserId);
  if (connection.status === "accepted") return { ok: true };
  if (connection.status === "unknown") {
    return {
      error: `Kunde inte avgöra verifiering, inget ändrades: ${connection.detail}`,
    };
  }
  // The detail rides along so the strip says *which* no it acted on — the pod
  // log and the event log are the only places the answer survives.
  return { ok: false, detail: connection.detail };
}

/**
 * Sync one member. Returns `{ added, removed, nickname, note }`, or `{ error }`.
 *
 * `options.roleMap` / `options.member` let a caller pass guild state it already
 * holds. `options.dryRun` computes everything and calls nothing — a parameter,
 * never a module flag, because the server handles requests concurrently and a
 * process-global switch would also silence a real linking running at that moment.
 */
export async function syncUserRoles(guildId, discordUserId, options = {}) {
  const { dryRun = false } = options;
  const scoutId = await storage.getLinkedScoutIDUserId(discordUserId);
  if (!scoutId) return { error: "Inte länkad till ScoutID" };

  const roleMap =
    options.roleMap ?? roleMapOf(await discord.getGuildRoles(guildId));
  const member =
    options.member ?? (await discord.getGuildMember(guildId, discordUserId));
  const currentRoleIds = new Set(member.roles);

  // Carried through every return below so the event log can write a name beside
  // the mention. The caller has the member; the log has only an id, and a lone
  // mention renders as `@okänd-användare` — see `who` in eventlog.js.
  const name = displayName(member) || null;

  const verified = await checkVerified(discordUserId, roleMap, currentRoleIds);
  if (verified.error) return { name, error: verified.error };

  // The gate above needs no ScoutNet, deliberately: stripping someone who lost
  // the Scout role is the security boundary and has to keep working during an
  // outage. Everything below genuinely needs ScoutNet — so bail out here, before
  // the first write, rather than remove roles we merely failed to confirm.
  let desired;
  let suffix;
  if (verified.ok) {
    try {
      desired = await getDesiredRoles(scoutId);
      suffix = await getNicknameSuffix(scoutId);
    } catch (e) {
      return {
        name,
        error: `Kunde inte hämta ScoutNet-data, inget ändrades: ${e.message}`,
      };
    }
  } else {
    desired = [UNVERIFIED_ROLE];
    suffix = "";
  }

  let nickname = null;
  try {
    const participant = verified.ok
      ? await scoutnet.getParticipant(scoutId)
      : null;
    nickname = await applyNickname(
      guildId,
      discordUserId,
      member,
      participant ? scoutnet.fullName(participant) : "",
      suffix,
      dryRun,
    );
  } catch (e) {
    console.error(`Error updating nickname for ${discordUserId}:`, e.message);
  }

  const { added, removed } = await applyRoles(guildId, discordUserId, {
    roleMap,
    currentRoleIds,
    desired,
    dryRun,
  });

  // Only when something moved: for an already-stripped member this is a state,
  // not an event, and logging it every night describes an action not taken.
  if (!verified.ok && changedAnything({ added, removed, nickname })) {
    console.log(
      `User ${discordUserId} has neither proof (${verified.detail}) — access stripped`,
    );
  }

  // Why nothing was there to give, when that is the whole answer. "Inga
  // ändringar" is equally true for a member who has every role and one who is
  // verified but not in the event, and only the sync knows which. Asked only
  // when the wish list is the bare marker, and free — the participant list is
  // already in the process cache.
  const note =
    verified.ok && desired.length === 1
      ? await explainMissingRoles(scoutId)
      : null;

  return {
    name,
    added,
    removed,
    nickname,
    note,
    stripReason: verified.ok ? null : verified.detail,
  };
}

/**
 * Strip a member who has the Scout role but no storage link. The bot cannot take
 * that managed role back, so this removes everything it *can* and sets
 * `Overifierad` — the same state the verification gate produces.
 */
export async function stripUnlinkedMember(
  guildId,
  discordUserId,
  roleMap,
  member,
  { dryRun = false } = {},
) {
  const { added, removed } = await applyRoles(guildId, discordUserId, {
    roleMap,
    currentRoleIds: new Set(member.roles),
    desired: [UNVERIFIED_ROLE],
    dryRun,
  });

  let nickname = null;
  try {
    nickname = await applyNickname(
      guildId,
      discordUserId,
      member,
      "",
      "",
      dryRun,
    );
  } catch (e) {
    console.error(`Error resetting nickname for ${discordUserId}:`, e.message);
  }

  return { name: displayName(member) || null, added, removed, nickname };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Courtesy pause, paid only when something was written — at 2500 members,
 * pausing regardless is eight minutes of sleeping to report that nothing moved.
 * The real rate-limit protection is the 429 retry in http.js.
 */
const WRITE_DELAY_MS = 200;

/**
 * Sync every linked member, then strip any member holding the Scout role with no
 * link behind it. Returns one `{ discordUserId, ... }` per member touched.
 */
export async function syncAllUserRoles(guildId, { dryRun = false } = {}) {
  await storage.clearScoutNetCache();

  // Fetched once, up front, so a ScoutNet outage aborts the run before anything
  // is written. Each member below would otherwise fail individually — one
  // request per user against an API that just proved it is down, and a report of
  // N identical errors. The orphan strip needs no ScoutNet but is skipped along
  // with the rest; it runs on every refresh, so an outage delays it.
  if (config.SCOUTNET_EVENT_ID) await scoutnet.getParticipants();

  const linkedUsers = await storage.getAllLinkedUsers();
  const linkedSet = new Set(linkedUsers.map((u) => u.discordUserId));
  const results = [];

  // Guild state, fetched once for the whole run. Per user it meant refetching
  // the entire role list — 151 division roles and growing — for every one of
  // 2500 members. Reading it once is also more consistent: this run is the only
  // writer.
  const roleMap = roleMapOf(await discord.getGuildRoles(guildId));
  const memberMap = new Map();
  for (const m of await discord.getGuildMembers(guildId)) {
    memberMap.set(m.user.id, m);
  }

  for (const { discordUserId } of linkedUsers) {
    try {
      const result = await syncUserRoles(guildId, discordUserId, {
        roleMap,
        // Absent for a link whose user has left the guild. syncUserRoles then
        // fetches, gets a 404, and it lands in `results` as an error —
        // `/audit-scoutid` category 4 lists them.
        member: memberMap.get(discordUserId),
        dryRun,
      });
      results.push({ discordUserId, ...result });
      if (changedAnything(result)) await sleep(WRITE_DELAY_MS);
    } catch (e) {
      // A throw skips the name syncUserRoles would have carried, and memberMap
      // is the same source it would have used.
      results.push({
        discordUserId,
        name: displayName(memberMap.get(discordUserId)) || null,
        error: e.message,
      });
    }
  }

  try {
    const scoutRole = roleMap.get(config.SCOUTNET_SCOUT_ROLE.toLowerCase());
    if (scoutRole) {
      for (const member of memberMap.values()) {
        if (!member.roles.includes(scoutRole.id)) continue; // not verified
        if (linkedSet.has(member.user.id)) continue; // linked → already synced
        try {
          const result = await stripUnlinkedMember(
            guildId,
            member.user.id,
            roleMap,
            member,
            { dryRun },
          );
          if (changedAnything(result)) {
            results.push({ discordUserId: member.user.id, ...result });
            await sleep(WRITE_DELAY_MS);
          }
        } catch (e) {
          results.push({
            discordUserId: member.user.id,
            name: displayName(member) || null,
            error: e.message,
          });
        }
      }
    }
  } catch (e) {
    console.error(`Error stripping unlinked members: ${e.message}`);
  }

  return results;
}

/**
 * Why the linking path granted nothing, in the words the event log needs.
 *
 * Read off the statuses the writes just returned, never asked again afterwards:
 * the answer is only knowable while they are happening, and a second pass over
 * Discord's API would be a second source of truth for one question.
 *
 * The refusal beats the missing role when both happened, because a member the
 * bot cannot write to at all explains every empty result on its own.
 */
function explainNothingGranted({ status, missing }) {
  if (status === 404) {
    return "kontot är inte med i servern — gjordes länkningen från ett annat konto?";
  }
  if (status === 403) {
    return "Discord nekade skrivningen — står botens roll för lågt?";
  }
  if (status != null) return `rollerna kunde inte skrivas (HTTP ${status})`;
  if (missing.length > 0) {
    return `saknas i servern: ${missing.join(", ")}`;
  }
  return null;
}

/**
 * Grant roles on the linking path.
 *
 * Returns `{ granted, problem, status }`: the names actually granted, why an
 * empty result is empty, and the first HTTP status a write failed with — the
 * linking page needs the 404 itself, not the sentence written for the log. Only ever *adds* — it runs before Discord has finished its
 * half of the flow, so it takes nothing away and cannot apply the verification
 * gate. Managed roles are skipped and reported as not granted: the absence of
 * `scout` from `granted` is the signal that Discord's half has not completed,
 * and it is not a `problem`.
 *
 * `heldRoleIds` are the roles the member already has. They count as granted
 * without a write, because a member who runs the linking several times in a row
 * would otherwise spend the bot's per-member rate limit on writes that change
 * nothing.
 */
export async function grantRoles(userId, roleNames, { heldRoleIds } = {}) {
  const granted = [];
  const missing = [];
  let status = null;
  const guildId = config.DISCORD_GUILD_ID;
  if (!guildId) return { granted, problem: null, status };

  try {
    const roleMap = roleMapOf(await discord.getGuildRoles(guildId));
    console.log(`Assigning roles [${roleNames.join(", ")}] to user ${userId}`);

    for (const roleName of roleNames) {
      const role = roleMap.get(roleName.toLowerCase());
      if (!role) {
        missing.push(roleName);
        console.warn(
          `Role "${roleName}" not found in guild — create it in Discord`,
        );
      } else if (role.managed) {
        console.log(
          `Skipping managed role "${roleName}" — Discord grants it, not the bot`,
        );
      } else if (heldRoleIds?.has(role.id)) {
        granted.push(roleName);
      } else {
        try {
          await discord.addRoleToUser(guildId, userId, role.id);
          granted.push(roleName);
        } catch (e) {
          status ??= e.status;
          console.error(
            `Failed to add role "${roleName}" (${role.id}) to user ${userId}: ${e.message}${discord.hintSuffix(e.status)}`,
          );
        }
      }
    }
  } catch (e) {
    status ??= e.status;
    console.error(`Error adding roles for ${userId}:`, e.message);
  }
  return {
    granted,
    problem: explainNothingGranted({ status, missing }),
    status,
  };
}

/**
 * Set a nickname on the linking path. Swallows its own errors — a rename must not
 * turn a completed linking into a failure. With no configured guild it falls back
 * to every guild the user's own token can see.
 *
 * Takes the name and the suffix apart rather than joined, so this path fits them
 * to Discord's limit the same way the sync does. Joined, the caller would be the
 * one deciding what gets cut — and it cut the suffix.
 */
export async function setNickname(userId, baseName, suffix = "") {
  try {
    const nick = fitNickname(baseName, suffix);
    const guildId = config.DISCORD_GUILD_ID;
    if (guildId) {
      await discord.updateGuildMemberNickname(guildId, userId, nick);
      return;
    }
    const tokens = await storage.getDiscordTokens(userId);
    if (!tokens) return;
    for (const guild of await discord.getUserGuilds(tokens)) {
      await discord.updateGuildMemberNickname(guild.id, userId, nick);
    }
  } catch (e) {
    console.error(`Error updating nickname for ${userId}:`, e.message);
  }
}
