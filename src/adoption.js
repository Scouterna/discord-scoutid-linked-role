import config, {
  ALL_SCOPE as ALL,
  divisionKinds,
  divisionLabel,
  divisionOptionName,
  scopeGroups,
} from "./config.js";
import * as scoutnet from "./scoutnet.js";
import * as storage from "./storage.js";
import * as discord from "./discord.js";
import { RELINK_INSTRUCTION } from "./metadata.js";
import {
  divisionName,
  divisionRoleName,
  padDiv,
  roleMapOf,
  UNVERIFIED_ROLE,
} from "./guild.js";

/**
 * Adoption: how many registered participants have actually linked, per group.
 *
 * **Nothing here knows what a `deltagare` or a `cmt` is.** The grouping falls
 * out of the three config maps, which is what makes it survive a
 * reorganisation:
 *
 *   SCOUTNET_FEE_ROLES      fee_id → category
 *   SCOUTNET_DIVISION_ROLES category → question + role patterns
 *   SCOUTNET_CATEGORY_ROLES category → flat role names, used here as the label
 *
 * A category with a division config splits by the answer to its question; one
 * without is a single group. Give a category a division config and the split
 * appears with no code change, which is the reason not to special-case anything.
 *
 * The labels are the configured *role* names, so the report speaks the same
 * vocabulary as Discord rather than inventing a second one.
 */

/** A category's heading: its flat roles if it has any, else its config key. */
const categoryLabel = (cfg, category) =>
  cfg.SCOUTNET_CATEGORY_ROLES?.[category]?.join(" + ") ?? category;

/** Which group this participant falls in — the label only; the caller counts. */
function groupLabel(cfg, category, participant) {
  const divConfig = cfg.SCOUTNET_DIVISION_ROLES?.[category];
  if (!divConfig) return categoryLabel(cfg, category);
  return divisionRoleName(
    divConfig,
    participant.questions?.[divConfig.questionId],
    category,
  );
}

/**
 * Count registered against linked, per group.
 *
 * `participants` is ScoutNet's map keyed by member number and `linkedUsers` is
 * what storage holds — the join works directly because a scoutid *is* a ScoutNet
 * member number.
 *
 * **Everyone who lands in no group is counted under `outside`, by reason.** The
 * groups alone answer "how many have linked" while quietly leaving out whoever
 * the grouping could not place, and those are the people something is wrong for:
 * a coverage report that hides them reads as complete when it is not. The four
 * reasons are different problems with different owners, so they are counted
 * apart rather than as one "övrigt".
 *
 * `cfg` defaults to the live config so a test can vary it: the claim in the
 * header is not observable otherwise.
 */
export function computeAdoption({
  participants,
  linkedUsers = [],
  cfg = config,
}) {
  const linkedScoutIds = new Set(linkedUsers.map((u) => String(u.scoutId)));
  const cats = new Map();
  let total = 0;
  let linked = 0;

  const outside = {
    cancelled: [],
    noFee: [],
    unmappedFee: [],
    notRegistered: [],
  };

  for (const [memberNo, p] of Object.entries(participants ?? {})) {
    const isLinked = linkedScoutIds.has(String(memberNo));
    const person = { name: scoutnet.fullName(p), memberNo, linked: isLinked };

    // Outside `total` as well as outside the groups: a withdrawn registration is
    // not someone we are waiting for, so counting them would depress the
    // coverage figure with people who are not missing.
    if (scoutnet.isCancelled(p)) {
      outside.cancelled.push({ ...person, when: scoutnet.cancelledLabel(p) });
      continue;
    }

    total++;
    if (isLinked) linked++;

    const category = cfg.SCOUTNET_FEE_ROLES?.[String(p.fee_id)];
    if (!category) {
      // Two different faults that look alike in the data. No `fee_id` at all is
      // an unconfirmed, unpaid registration — ScoutNet's problem, and it may
      // resolve itself. A `fee_id` with no row in `SCOUTNET_FEE_ROLES` is ours,
      // and it is fixed by editing the ConfigMap. Either way the person gets no
      // category, division or nickname role.
      const bucket = p.fee_id == null ? outside.noFee : outside.unmappedFee;
      bucket.push({ ...person, feeId: p.fee_id ?? null });
      continue;
    }

    if (!cats.has(category)) {
      cats.set(category, {
        category,
        label: categoryLabel(cfg, category),
        groups: new Map(),
      });
    }
    const groups = cats.get(category).groups;
    const label = groupLabel(cfg, category, p);
    if (!groups.has(label))
      groups.set(label, { label, total: 0, linked: 0, missing: [] });
    const g = groups.get(label);
    g.total++;
    if (isLinked) g.linked++;
    else g.missing.push({ name: scoutnet.fullName(p), memberNo });
  }

  const categories = [...cats.values()].map((c) => {
    const groups = [...c.groups.values()].sort((a, b) =>
      a.label.localeCompare(b.label, "sv"),
    );
    return {
      ...c,
      groups,
      total: groups.reduce((n, g) => n + g.total, 0),
      linked: groups.reduce((n, g) => n + g.linked, 0),
    };
  });
  categories.sort((a, b) => a.label.localeCompare(b.label, "sv"));

  // A link whose scoutid is in no registration. They linked, so they hold the
  // marker roles, but no group can contain them — and the sync has nothing to
  // give them beyond the marker. The discord id rides along because it is what
  // `/status-scoutid personid:` takes.
  for (const u of linkedUsers) {
    if (!Object.hasOwn(participants ?? {}, String(u.scoutId))) {
      outside.notRegistered.push({
        scoutId: String(u.scoutId),
        discordUserId: u.discordUserId,
      });
    }
  }

  outside.total = Object.values(outside).reduce(
    (n, list) => n + (Array.isArray(list) ? list.length : 0),
    0,
  );

  // `links` counts link rows, registered or not: the figure the nightly backup
  // also records, so a dashboard can draw both as one line.
  return { total, linked, links: linkedUsers.length, categories, outside };
}

/** Reads the live data and computes. Split out so the maths needs no network. */
export async function runAdoption() {
  const [participants, linkedUsers] = await Promise.all([
    scoutnet.getParticipants(),
    storage.getAllLinkedUsers(),
  ]);
  return computeAdoption({ participants, linkedUsers });
}

const pct = (linked, total) =>
  total === 0 ? "–" : `${Math.round((linked / total) * 100)}%`;

/**
 * The four ways out of the grouping: what it is called, what it means, and who
 * can do something about it. `short` is the summary line's wording, which cannot
 * be derived by lowercasing `label` — that turns ScoutNet into scoutnet.
 *
 * **No markup in `why`.** These strings only ever reach the attachment, and
 * Discord renders nothing in a file: a backtick would arrive as a backtick.
 *
 * `linkedNote` says what the count of *linked* people in that bucket means, and
 * it differs per bucket: a cancelled member who is still linked holds roles they
 * should not, while an unmapped one linked and simply got nothing for it.
 */
const OUTSIDE_REASONS = [
  {
    key: "cancelled",
    label: "Avbokade i ScoutNet",
    short: "avbokade",
    why: "Räknas inte som anmälda. Den som ändå är länkad behåller sina roller tills synken körs — /audit-scoutid kategori 5 listar dem.",
    linkedNote: "fortfarande länkad",
  },
  {
    key: "noFee",
    label: "Utan fee_id",
    short: "utan fee_id",
    why: "Obekräftad och obetald anmälan i ScoutNet. Ingen kategori går att härleda, alltså ingen division- eller smeknamnsroll — den som länkat sig får bara markerarrollen. Löser sig när anmälan bekräftas.",
    linkedNote: "länkad",
  },
  {
    key: "unmappedFee",
    label: "fee_id utan mappning",
    short: "med omappad fee_id",
    why: "Avgiften finns i ScoutNet men saknas i SCOUTNET_FEE_ROLES, så den som länkat sig får bara markerarrollen. Det här är vårt att laga: lägg till raden i configmappen.",
    linkedNote: "länkad",
  },
  {
    key: "notRegistered",
    label: "Länkade utan anmälan",
    short: "länkade utan anmälan",
    why: "Har länkat sig men finns inte i deltagarlistan. Antingen fel scoutid vid länkningen, eller inte anmäld till eventet.",
  },
];

/** Swedish plural for the counts beside a reason: "1 länkad", "3 länkade". */
const plural = (n, singular) => `${n} ${n === 1 ? singular : `${singular}e`}`;

/** Fold a sentence to the attachment's width; a file has no soft wrap. */
function wrap(text, indent = "  ", width = 78) {
  const out = [];
  let line = indent;
  for (const word of text.split(" ")) {
    if (line.length > indent.length && line.length + 1 + word.length > width) {
      out.push(line);
      line = indent + word;
    } else {
      line = line.length > indent.length ? `${line} ${word}` : line + word;
    }
  }
  out.push(line);
  return out;
}

/** The reasons with anything in them, so an empty one costs no lines. */
const outsidePresent = (outside) =>
  OUTSIDE_REASONS.map((r) => ({ ...r, people: outside?.[r.key] ?? [] })).filter(
    (r) => r.people.length > 0,
  );

const countLinked = (people) => people.filter((x) => x.linked).length;

/**
 * Plain text, for the attachment. Discord renders nothing in a file, and at 130
 * groups this report is far past the 2000-character message limit.
 */
export function formatAdoptionText(result, { includeMissing = false } = {}) {
  const lines = ["ADOPTION — LÄNKADE AV ANMÄLDA", ""];
  lines.push(
    `${result.total} anmälda (exkl. avbokade) · ${result.linked} länkade · ${pct(result.linked, result.total)}`,
  );

  for (const c of result.categories) {
    lines.push("");
    const head = `${c.label}: ${c.linked}/${c.total} (${pct(c.linked, c.total)})`;
    lines.push(head);
    lines.push("-".repeat(head.length));
    for (const g of c.groups) {
      lines.push(
        `  ${g.label.padEnd(22)} ${String(g.linked).padStart(4)}/${String(g.total).padEnd(5)} ${pct(g.linked, g.total).padStart(4)}`,
      );
    }
  }

  const present = outsidePresent(result.outside);
  if (present.length > 0) {
    lines.push("");
    const head = `Utanför grupperna: ${result.outside.total}`;
    lines.push(head);
    lines.push("=".repeat(head.length));
    for (const r of present) {
      const suffix = r.linkedNote
        ? `  (${plural(countLinked(r.people), r.linkedNote)})`
        : "";
      lines.push(
        `  ${r.label.padEnd(22)} ${String(r.people.length).padStart(4)}${suffix}`,
      );
    }

    for (const r of present) {
      lines.push("", `${r.label} — ${r.people.length}`);
      lines.push("-".repeat(`${r.label} — ${r.people.length}`.length));
      lines.push(...wrap(r.why));
      // A cancelled bucket is hundreds of people and none of them need doing
      // anything about — except the ones who are still linked, who are the whole
      // reason the count is here. The other buckets are small and listed whole.
      const listed =
        r.key === "cancelled" ? r.people.filter((x) => x.linked) : r.people;
      if (r.key === "cancelled" && listed.length === 0) continue;
      for (const x of listed) lines.push(`  · ${outsidePerson(r.key, x)}`);
    }
  }

  if (includeMissing) {
    lines.push("", "SAKNAS", "======");
    for (const c of result.categories) {
      for (const g of c.groups) {
        if (g.missing.length === 0) continue;
        lines.push("", `${g.label} — ${g.missing.length} saknas`);
        for (const m of g.missing) lines.push(`  · ${m.name} (${m.memberNo})`);
      }
    }
  }

  return lines.join("\n").trimEnd() + "\n";
}

/** One person in an `outside` bucket, with the detail that bucket turns on. */
function outsidePerson(key, x) {
  if (key === "notRegistered")
    return `scoutid ${x.scoutId} — discord-id ${x.discordUserId}`;
  const tail =
    key === "cancelled"
      ? ` avbokad ${x.when}`
      : key === "unmappedFee"
        ? ` fee_id=${x.feeId}`
        : "";
  return `${x.name} (${x.memberNo})${tail}${x.linked ? " — länkad" : ""}`;
}

/** One line per category, for the inline reply. */
export function formatAdoptionSummary(result) {
  const lines = [
    `**Adoption** — ${result.linked} av ${result.total} anmälda har länkat sig (${pct(result.linked, result.total)})`,
  ];
  for (const c of result.categories) {
    lines.push(
      `• ${c.label}: ${c.linked}/${c.total} (${pct(c.linked, c.total)})`,
    );
  }
  const present = outsidePresent(result.outside);
  if (present.length > 0) {
    lines.push(
      `⚠️ Utanför grupperna: ` +
        present.map((r) => `${r.people.length} ${r.short}`).join(" · ") +
        " — se filen för vilka och varför",
    );
  }
  return lines.join("\n");
}

// --- One division, for the leaders who run it ---

/**
 * Who may see which division. `SCOUTNET_ADOPTION_SCOPE` maps a category to the
 * categories its members see, at their *own* division: `ledare:deltagare+ledare`
 * lets a leader in troop 12 see the participants and leaders of troop 12, and
 * nobody else. A category with no row sees nothing — the command is then
 * admin-only for them, as it always was.
 *
 * `*` instead of a category list means everything, as an admin sees it: the
 * whole report, and any division by name. `cmt:*` is the case it exists for —
 * the event's staff need the overview without being Discord administrators, and
 * granting Administrator for a report would grant far more than the report.
 *
 * Returns `{ all: true }` for that, `{ division, categories }`,
 * `{ waiting: true }` for someone in a scoped
 * category who has no division yet, or `null` for everyone else. A cancelled
 * registration is `null`: the troop is no longer theirs.
 */
export function leaderScope(participant, cfg = config) {
  if (!participant || scoutnet.isCancelled(participant)) return null;
  const category = cfg.SCOUTNET_FEE_ROLES?.[String(participant.fee_id)];
  const categories = cfg.SCOUTNET_ADOPTION_SCOPE?.[category];
  if (categories?.includes(ALL)) return { all: true };
  const divConfig = cfg.SCOUTNET_DIVISION_ROLES?.[category];
  if (!categories || !divConfig) return null;
  const answer = participant.questions?.[divConfig.questionId];
  return answer
    ? { division: padDiv(answer), categories }
    : { waiting: true, categories };
}

/** A division as typed, in the form the report and the roles use. */
export const padDivision = (division) => padDiv(String(division).trim());

/**
 * A division as someone typed it — the value (`12`) or its configured name
 * (`Musen`) — as the value. A name is what a group whose values are opaque
 * option ids is known by, so it has to work as input too. Matching is
 * case-insensitive and looks at the given categories' own names before the
 * shared ones; an unknown name is returned as typed and simply matches nobody.
 */
export function resolveDivision(input, categories, cfg = config) {
  const typed = String(input ?? "").trim();
  const names = cfg.SCOUTNET_DIVISION_NAMES ?? {};
  const wanted = typed.toLowerCase();
  const keys = [
    ...categories.flatMap((c) =>
      Object.keys(names).filter((k) => k.startsWith(`${c}/`)),
    ),
    ...Object.keys(names).filter((k) => !k.includes("/")),
  ];
  for (const key of keys) {
    if (names[key].toLowerCase() === wanted) return key.split("/").pop();
  }
  return padDiv(typed);
}

export { scopeGroups, divisionKinds };

/**
 * The views a typed division opens within one kind: one per scope group of
 * that kind, each with the typed text resolved against that group's names.
 *
 * A typed *name* opens only the group that name belongs to. Resolution falls
 * back to the shared, unprefixed names, so without this check a shared name
 * would open every group's division with that value. A typed *value* opens
 * every group — which of them have anyone in it is the caller's to decide,
 * since that needs the participant list.
 */
export function divisionViews(typed, groups, cfg = config) {
  const wanted = String(typed).trim().toLowerCase();
  const views = groups.map((categories) => {
    const division = resolveDivision(typed, categories, cfg);
    const name = divisionName(
      categories[0],
      division,
      cfg.SCOUTNET_DIVISION_NAMES,
    );
    return { division, categories, byName: name?.toLowerCase() === wanted };
  });
  const named = views.filter((v) => v.byName);
  return (named.length > 0 ? named : views).map(({ division, categories }) => ({
    division,
    categories,
  }));
}

/**
 * Who gets which view, given the division options the caller filled in —
 * `asked` is `{ option: typed }`. Pure, so the boundary is testable apart from
 * Discord and ScoutNet. Returns `{ overall: true }`, `{ views, kind }` or
 * `{ error }`.
 *
 * **Nobody but `seesAll` crosses a boundary.** Someone with a scope sees their
 * own division of their own kind and nothing else: a troop leader asking for
 * `ist-patrull:` is refused exactly like one asking for another troop, and an
 * IST asking for `avdelning:` the same.
 */
export function planDivisionRequest({ asked, own, seesAll, cfg = config }) {
  const kinds = divisionKinds(cfg);
  const given = kinds.filter((k) => asked[k.option] != null);
  if (given.length > 1)
    return {
      error: `Ange bara en av ${given.map((k) => `\`${k.option}\``).join(" och ")}.`,
    };
  const [kind] = given;

  if (seesAll) {
    if (!kind) return { overall: true };
    const typed = String(asked[kind.option]).trim();
    // A value or a configured name, so not only numbers — but a division is
    // never blank, and nothing typed by hand is a hundred characters long.
    if (!typed || typed.length > 100)
      return {
        error: `Ogiltig \`${kind.option}\` — ange ett värde eller ett namn, t.ex. \`12\`.`,
      };
    // Without a scope there is no notion of what a division contains, and an
    // empty report would read as an empty troop.
    if (kind.groups.length === 0)
      return {
        error: `\`SCOUTNET_ADOPTION_SCOPE\` är inte satt, så det finns ingen vy per ${kind.label}.`,
      };
    return { views: divisionViews(typed, kind.groups, cfg), kind };
  }

  // The kind and group are found by the set, not by its first category: the
  // scope may list a set in any order, and its label must not depend on that.
  const setKey = (cats) => [...cats].sort().join("+");
  const ownKind = kinds.find((k) =>
    k.groups.some((g) => setKey(g) === setKey(own.categories)),
  );
  const group =
    ownKind?.groups.find((g) => setKey(g) === setKey(own.categories)) ??
    own.categories;
  const { label, option: ownOption } = ownKind ?? {
    label: divisionLabel(group[0], cfg),
    option: divisionOptionName(divisionLabel(group[0], cfg)),
  };
  if (own.waiting)
    return {
      error: `Du har ingen ${label} i ScoutNet än, så det finns ingen att visa.`,
    };
  if (
    kind &&
    (kind.option !== ownOption ||
      resolveDivision(asked[kind.option], group, cfg) !== own.division)
  )
    return { error: `Du kan bara se din egen ${label}, ${own.division}.` };
  return {
    views: [{ division: own.division, categories: group }],
    kind: { label, option: ownOption },
  };
}

/**
 * Where each person in one division stands, from registration to seeing the
 * channels. The stages are the ways the path actually breaks, in the order a
 * person walks it, and each is someone else's next step:
 *
 *   notLinked    never linked — or linked from nowhere we can see. The bot cannot
 *                tell "in the server, not linked" from "never joined": without a
 *                link there is nothing that ties a Discord account to a scoutid.
 *   notInServer  linked, but that account is not a member. Left, or linked from a
 *                second account.
 *   pending      in the server, has not accepted the rules — sees no channel at
 *                all, however right the roles are.
 *   unverified   carries `Overifierad`: the sync found no proof of verification
 *                and stripped the roles. Only the member can fix it, by relinking.
 *   done         in, and sees what they should.
 *
 * `unverified` reads the role the sync set rather than probing the OAuth grant:
 * the probe may refresh and store a token, and this report must stay read-only.
 * The cost is up to a night's lag, which is the sync's own cadence.
 *
 * Someone linked from two accounts counts by the one furthest along.
 */
export const STAGES = [
  "notLinked",
  "notInServer",
  "pending",
  "unverified",
  "done",
];

export function computeDivision({
  participants,
  linkedUsers = [],
  members = [],
  guildRoles = [],
  division,
  categories,
  cfg = config,
}) {
  const div = padDiv(division);
  const accounts = new Map();
  for (const u of linkedUsers) {
    const id = String(u.scoutId);
    if (!accounts.has(id)) accounts.set(id, []);
    accounts.get(id).push(u.discordUserId);
  }
  const memberById = new Map(members.map((m) => [m.user?.id, m]));
  const unverifiedId = roleMapOf(guildRoles).get(
    UNVERIFIED_ROLE.toLowerCase(),
  )?.id;

  const stageOfAccount = (id) => {
    const m = memberById.get(id);
    if (!m) return 1;
    if (m.pending) return 2;
    return unverifiedId && m.roles?.includes(unverifiedId) ? 3 : 4;
  };

  // The stage, and the usernames of the accounts that reached it. Only those:
  // the report names the account a leader can find, and for someone who is in,
  // a stray second link that never joined is not it. The username comes off the
  // member list, so an account that is not in the server has none here — and
  // nobody could mention it anyway.
  const standingOf = (scoutId) => {
    const staged = (accounts.get(scoutId) ?? []).map((id) => [
      id,
      stageOfAccount(id),
    ]);
    const best = Math.max(0, ...staged.map(([, stage]) => stage));
    return {
      stage: STAGES[best],
      usernames: staged
        .filter(([, stage]) => stage === best)
        .map(([id]) => memberById.get(id)?.user?.username)
        .filter(Boolean),
    };
  };

  const stages = Object.fromEntries(STAGES.map((s) => [s, []]));
  const byCategory = new Map(
    categories.map((c) => [
      c,
      { category: c, label: categoryLabel(cfg, c), total: 0, done: 0 },
    ]),
  );

  for (const [memberNo, p] of Object.entries(participants ?? {})) {
    if (scoutnet.isCancelled(p)) continue;
    const category = cfg.SCOUTNET_FEE_ROLES?.[String(p.fee_id)];
    const divConfig = cfg.SCOUTNET_DIVISION_ROLES?.[category];
    if (!byCategory.has(category) || !divConfig) continue;
    const answer = p.questions?.[divConfig.questionId];
    if (!answer || padDiv(answer) !== div) continue;

    const { stage, usernames } = standingOf(String(memberNo));
    const c = byCategory.get(category);
    c.total++;
    if (stage === "done") c.done++;
    stages[stage].push({
      name: scoutnet.fullName(p) || memberNo,
      memberNo,
      category,
      usernames,
    });
  }

  for (const list of Object.values(stages))
    list.sort((a, b) => a.name.localeCompare(b.name, "sv"));

  const groups = [...byCategory.values()];
  return {
    division: div,
    name: divisionName(categories[0], div, cfg.SCOUTNET_DIVISION_NAMES),
    label: divisionLabel(categories[0], cfg),
    categories: groups,
    total: groups.reduce((n, c) => n + c.total, 0),
    done: stages.done.length,
    stages,
  };
}

/**
 * Reads the live data once and computes each view. Views with nobody in them
 * are dropped — a typed `07` opens both troop and patrol, and only one may
 * exist — unless all are empty, when the first stays so the reply can say so.
 */
export async function runDivisions(guildId, views) {
  const [participants, linkedUsers, members, guildRoles] = await Promise.all([
    scoutnet.getParticipants(),
    storage.getAllLinkedUsers(),
    discord.getGuildMembers(guildId),
    discord.getGuildRoles(guildId),
  ]);
  const results = views.map(({ division, categories }) =>
    computeDivision({
      participants,
      linkedUsers,
      members,
      guildRoles,
      division,
      categories,
    }),
  );
  const nonEmpty = results.filter((r) => r.total > 0);
  return nonEmpty.length > 0 ? nonEmpty : results.slice(0, 1);
}

/**
 * The stages as a leader reads them, in the order a person walks the path, each
 * with what it means. Everyone is named, the done included: "who is in?" is as
 * much the question as "who is stuck?", and a count alone answers neither.
 */
const STAGE_TEXT = [
  {
    key: "notLinked",
    icon: "❌",
    label: "Har inte länkat sig",
    why: "Kan vara med i servern utan att ha länkat, eller inte ha gått med alls — boten ser inte skillnad.",
  },
  {
    key: "notInServer",
    icon: "🚪",
    label: "Länkad, men inte med i servern",
    why: "Har lämnat, eller länkade från ett annat Discord-konto än det de använder.",
  },
  {
    key: "pending",
    icon: "⏳",
    label: "Har inte accepterat serverns regler",
    why: "Ser inga kanaler förrän de gjort det, oavsett roller.",
  },
  {
    key: "unverified",
    icon: "⚠️",
    label: `Har tappat ${config.SCOUTNET_SCOUT_ROLE}-rollen`,
    why: `Måste ${RELINK_INSTRUCTION}.`,
  },
  { key: "done", icon: "✅", label: "Inne och ser sina kanaler" },
];

/** A category label as a heading: `deltagare` reads as a typo at line start. */
const capitalize = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/**
 * The division report: one person per line under each stage, since a
 * comma-separated paragraph of 34 names is a wall nobody scans for the one they
 * are looking for. The explanations are Discord's small text (`-#`), so the
 * names carry the weight.
 *
 * `plain` is the attachment's rendering — Discord renders nothing in a file, so
 * no `**`, no `-#`. A person outside the scope's first category is marked with
 * theirs, so a leader in the list reads as a leader.
 *
 * Everyone who is in the server is followed by their Discord username, as
 * `@name` — what a leader types to mention someone the name does not find.
 * The nickname is ScoutNet's name and the search only matches from its start,
 * so a surname alone finds nobody and a common first name finds thirty.
 * `usernames: false` leaves them out, for the message that has no room for
 * them (see `divisionReply`).
 */
export function formatDivision(
  result,
  { plain = false, usernames = true } = {},
) {
  const b = (s) => (plain ? s : `**${s}**`);
  const small = (s) => (plain ? `  ${s}` : `-# ${s}`);
  const label = result.label ?? "avdelning";
  const title = `${capitalize(label)} ${result.division}${result.name ? ` – ${result.name}` : ""}`;
  const lines = [
    `${b(title)} · ${result.done} av ${result.total} är inne (${pct(result.done, result.total)})`,
  ];
  if (result.categories.length > 1)
    lines.push(
      small(
        result.categories
          .map((c) => `${capitalize(c.label)} ${c.done}/${c.total}`)
          .join(" · "),
      ),
    );
  if (result.total === 0) {
    lines.push("", `Ingen anmäld i ScoutNet har ${label} ${result.division}.`);
    return lines.join("\n");
  }

  const first = result.categories[0]?.category;
  const labelOf = new Map(
    result.categories.map((c) => [c.category, capitalize(c.label)]),
  );
  const person = (x) => {
    const role = x.category === first ? null : labelOf.get(x.category);
    const own = (usernames ? (x.usernames ?? []) : []).map((u) => `@${u}`);
    if (plain) {
      return (
        x.name +
        (role ? ` (${role})` : "") +
        (own.length > 0 ? ` — ${own.join(", ")}` : "")
      );
    }
    // As code: a username may hold `__` or `_x_`, which Discord would render
    // as underline or italics and so show a name nobody can type.
    return [x.name, role && `*${role}*`, ...own.map((u) => `\`${u}\``)]
      .filter(Boolean)
      .join(" · ");
  };

  for (const s of STAGE_TEXT) {
    const people = result.stages[s.key];
    if (people.length === 0) continue;
    lines.push("", `${s.icon} ${b(`${s.label} (${people.length})`)}`);
    if (s.why) lines.push(small(s.why));
    for (const x of people) lines.push(`${plain ? "  ·" : "-"} ${person(x)}`);
  }
  const anyUsername = Object.values(result.stages).some((people) =>
    people.some((x) => x.usernames?.length > 0),
  );
  if (usernames && anyUsername)
    lines.push(
      "",
      small(
        "@-namnet är personens användarnamn i Discord. Hittar du inte någon på namnet, skriv det i stället.",
      ),
    );
  return lines.join("\n");
}

/**
 * What a division request is answered with: `{ content }` when it all fits in
 * one message, `{ content, file }` when something had to move to an attachment.
 *
 * **The usernames give way before the names do.** A username is up to 32
 * characters and a full troop is forty people, so they can be what takes a
 * report past the message limit — and the list of who stands where is what a
 * leader asked for, while a username is looked up for one person now and then.
 * So a report that does not fit loses the usernames from the message first and
 * keeps them in the file, and only one too long even then becomes a summary
 * line with everything in the file.
 *
 * `limit` is the caller's, since it is Discord's and not this report's.
 */
export function divisionReply(results, limit) {
  const joined = (opts) =>
    results.map((r) => formatDivision(r, opts)).join("\n\n");

  const whole = joined();
  if (whole.length <= limit) return { content: whole };

  const file = joined({ plain: true });
  const names = `${joined({ usernames: false })}\n\n-# Användarnamnen i Discord står i den bifogade filen.`;
  if (names.length <= limit) return { content: names, file };

  const head = results
    .map(
      (r) =>
        `${capitalize(r.label)} ${r.division}${r.name ? ` – ${r.name}` : ""}: ${r.done} av ${r.total} är inne`,
    )
    .join(" · ");
  return { content: `${head} — hela listan i bifogad fil`, file };
}
