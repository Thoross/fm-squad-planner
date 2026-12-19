-- The checked text of every closed vocabulary, copied verbatim from the DDL.
--
-- Provenance: the DDL is recorded in the answers of the two server tickets this
-- file names, which ADR 0002 (squad entities) and ADR 0001 (the save spine) in
-- `fm-squad-planner-server` decide. Those answers live in the Obsidian vault,
-- outside every repo, so this fixture is the package's copy of them -- and
-- `test/vocabularies-match-ddl.test.ts` is what keeps it honest.
--
-- Why a copy and not a reference: CI cannot reach the vault, and ADR 0002 makes
-- these spellings *checked text* rather than a Postgres enum, so the module and
-- the database can only be held together by a diff. This is the only place that
-- drift is catchable (client ADR 0001).
--
-- **When the DDL changes, update this file in the same commit.** It is a hand
-- copy, which is why the test compares exactly: order, spelling and membership.

-- ADR 0001 — the save spine (ticket 05)
  check (save_type in ('single_club','journeyman'))
  check (game_label in ('FM26','FM27'))
  check (wage_budget_period in ('per_week','per_annum'))

-- ADR 0002 — squad entities (ticket 07)
  check (current_ability_scale in ('first_team','youth'))
  check (contract_type in ('youth','amateur','part_time','full_time'))
  check (ownership in ('owned','on_loan','loaned_out'))
  check (homegrown_status in ('trained_at_club','trained_in_country','none'))
  check (availability in ('available','injured','long_term_absent'))
  check (wage_period in ('per_week','per_annum'))
  check (hierarchy in ('team_leader','highly_influential','influential','other'))
  check (priority in ('high','medium','low'))

-- client ADR 0030 — a target's expected wage (server migration 0012)
  check (expected_wage_period in ('per_week','per_annum'))
