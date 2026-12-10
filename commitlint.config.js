// Commit message rules, enforced by .githooks/commit-msg.
//
// Conventional Commits, with a scope allowed (`feat(adoption): …`), narrowed so a
// subject fits a terminal `git log --oneline` and nothing the preset only warns
// about slips through: commitlint exits 0 on a warning, so a warning is a rule
// nobody follows. Merge commits are skipped by commitlint's default ignores.
export default {
  extends: ["@commitlint/config-conventional"],
  rules: {
    "header-max-length": [2, "always", 72],
    "body-leading-blank": [2, "always"],
    "footer-leading-blank": [2, "always"],
    // A subject often starts with a name – ESLint, ScoutNet, /refresh-scoutid – and
    // the preset reads a capitalized name as sentence case.
    "subject-case": [0],
  },
};
