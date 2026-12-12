-- migrate: contract
--
-- Marked contract only because it drops and re-adds constraints. Each is
-- replaced by the same rule in the same transaction, so the running revision
-- sees no difference and needs no release before it.
--
-- The uniques inside one save become deferrable (server v1 ticket 09).
--
-- A batch is one user action, judged as a whole on the save as it leaves it
-- (ADR 0006, ADR 0032 §2). Its SQL writes the rows table by table, so with
-- immediate checks an ordinary action can trip a unique halfway through:
--
-- - reordering a depth chart swaps two slots' ranks;
-- - changing shape deletes one position and creates another on the same slot;
-- - moving a player between slots, a sale or a signing between rows.
--
-- They stay INITIALLY IMMEDIATE, so every other write checks them per
-- statement as before. applyBatch runs SET CONSTRAINTS … DEFERRED, and the
-- check happens at its commit. Group B has already refused an end state that
-- would break one.
--
-- A unique constraint cannot be altered to deferrable, so each is dropped and
-- added again. None is the target of a foreign key. The partial unique index on
-- a signed player becomes an exclusion constraint, which can be deferred and
-- keeps the WHERE clause.

alter table formation_positions
  drop constraint formation_positions_formation_id_slot_code_key,
  add constraint formation_positions_formation_id_slot_code_key
    unique (formation_id, slot_code) deferrable initially immediate;

alter table depth_slots
  drop constraint depth_slots_formation_position_id_rank_key,
  add constraint depth_slots_formation_position_id_rank_key
    unique (formation_position_id, rank) deferrable initially immediate,
  drop constraint depth_slots_formation_position_id_player_id_key,
  add constraint depth_slots_formation_position_id_player_id_key
    unique (formation_position_id, player_id) deferrable initially immediate;

alter table transfer_plans
  drop constraint transfer_plans_season_id_key,
  add constraint transfer_plans_season_id_key
    unique (season_id) deferrable initially immediate;

alter table transfer_plan_sales
  drop constraint transfer_plan_sales_plan_id_player_id_key,
  add constraint transfer_plan_sales_plan_id_player_id_key
    unique (plan_id, player_id) deferrable initially immediate;

drop index transfer_plan_targets_one_per_signed_player;
alter table transfer_plan_targets
  add constraint transfer_plan_targets_one_per_signed_player
    exclude using btree (signed_player_id with =) where (signed_player_id is not null)
    deferrable initially immediate;
