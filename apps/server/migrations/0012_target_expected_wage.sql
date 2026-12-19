-- A transfer target's expected wage (client ADR 0030 §1): an amount and the
-- period FM reported it in, set together or not at all, the same pairing and
-- type as players.wage_amount and players.wage_period. null is no expectation
-- recorded, which is not 0. It is reference only and never counts toward the
-- wage bill. Every existing row is null/null, so there is no backfill.

alter table transfer_plan_targets
  add column expected_wage_amount numeric(14,2) check (expected_wage_amount >= 0),
  add column expected_wage_period text
    check (expected_wage_period in ('per_week','per_annum')),
  add check ((expected_wage_amount is null) = (expected_wage_period is null));
