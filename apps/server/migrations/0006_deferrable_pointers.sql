-- The three pointers into a save's own children become deferrable (server v1
-- ticket 07).
--
-- createSave writes a whole document in one transaction, and every row must
-- land at version 1, as the local store's do (ADR 0006, the client's
-- conformance suite). A save points at its active club, and a club at its
-- active season and formation, but each child's FK points back at its parent,
-- so with immediate checks the pointers could only be set by a second UPDATE.
-- set_row_version() would then move the save and the club to version 2.
--
-- They stay INITIALLY IMMEDIATE, so every other write checks them per
-- statement as before. createSave alone runs SET CONSTRAINTS … DEFERRED, and
-- the check happens at its commit. Group B's dangling_pointer rule has already
-- refused a pointer to a row the document does not hold.

alter table saves alter constraint saves_active_club_fk deferrable initially immediate;
alter table clubs alter constraint clubs_active_season_fk deferrable initially immediate;
alter table clubs alter constraint clubs_active_formation_fk deferrable initially immediate;
