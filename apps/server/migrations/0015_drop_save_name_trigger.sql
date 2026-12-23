-- migrate: contract
-- The contract half of 0014 (ADR 0024 §3). Every live API revision inserts
-- saves.name, so an insert without one is a bug, and the column's not null
-- refuses it. API revisions from before 0014 can't create saves after this.
drop trigger name_save_after_manager on saves;
drop function name_save_after_manager();
