# Celestial 2.0 staging database

**For a new, disposable staging Supabase project only.** Do not run 001_schema.sql against the existing Celestial production database. It has a guard that aborts if any of the target tables already exists. No production migration has been approved or applied.

The supplied schema preserves the current nemesam columns (including gameId, dob, friend_status, file, and three note visibility fields). The staging UID column is unique and non-null because the production integrity check reported 764 distinct UIDs across 764 rows. The database row ID is the relationship key for encounters and history. Categories use the existing text-array UID list and JSONB custom categories shape; confirm the actual array element type before production migration.

Encounter timestamps must be backed by user input or a valid source filename. Do not substitute created_at for a historical encounter. There are 48 missing filenames; they remain undated until the user logs an encounter or supplies a known timestamp.

All data tables start with row-level security enabled and browser roles denied. A future authenticated server API will validate Supabase Auth identity and the role in workspace_members, select only fields permitted for that role, and never return admin history or private notes to friends/public. Service keys must stay server-side, and legacy routes must not be connected to this staging database. 
   
Player history captures full before/after database rows. Deleting players will be implemented as soft deletion; normal API grants deny hard deletes. Existing data/history import and category history are future work. Do not put production data or credentials in GitHub.

## Setup
1. Create a separate Supabase project named celestial-v2-staging (or use a confirmed empty test project).
2. Open that staging project's SQL Editor, copy 001_schema.sql, and execute it once.
3. Verify that the six application tables exist and RLS is enabled.
4. Do not import production records yet. Add test data and configure staging authentication only after the next code milestone.

## 009: access levels

Apply 009_friend_access.sql after 008. Admins use the existing workspace; friends authenticate through /workspace/connect or /friends and can read every active player's UID, name, nickname, public note and friends note. The public home page performs exact UID lookups only and returns UID, name and public note. Archived records, private notes and history are never returned by either read-only endpoint. Create a test account under Supabase Authentication, then enroll its email from the admin shield button. Revoke membership to deny subsequent authenticated requests. The legacy APIs are disabled on v2 and the historical public backups have been moved outside the web root. The original Git history is not rewritten.

## 010: first met date

Apply 010_first_met_visibility.sql after 009 to restore public and friend first interaction dates. Only the date (IST) of the earliest non-removed encounter is returned. Unknown dates are not fabricated from import timestamps, and archived players stay hidden. No rows are modified.

## 011: permanent deletion

Apply 011_permanent_delete.sql after 010. No data is deleted by the migration. An admin must archive a profile first, then type its exact UID in the Archived profile. The server verifies admin membership and checks the archived timestamp inside an atomic transaction. Deletes the profile, all encounters and profile history, and removes live category/star memberships. The directory applies only the confirmed deletion delta; normal archive remains reversible. Historical import receipts and external backups are retained.

## 012: fast profile loads

Apply 012_fast_profile.sql after 011. After server auth, the selected profile, current admin membership, encounters, history and star state are fetched in a single consistent database RPC. The server still maps the same profile response, including removed encounter audit entries, and the existing authorized read is retained as a fallback if staging has not applied the migration. Unique search results are prefetched in the current admin workspace in memory. No full registry or player history is stored in browser persistence. No production or staging player rows are modified.


## 013: independent gender field
Apply 013_separate_gender.sql after 012. Explicit standalone M/F tags are transferred into the separate admin-only gender field; unrelated tags are preserved. Profiles with both values are flagged for manual review. Missing values stay unspecified. Normal history triggers record changes. The directory and batch RPCs include gender, while friend/public projections remain unchanged. Run the migration before using the updated app.


## 014: friend note search
Apply 014_friend_note_search.sql after 013. Friend-only search checks active membership on every page and returns matching active UIDs using public and friends notes only. No private notes, archived players or note bodies are returned by the search. No player data is changed.


## 015: migrate full-word legacy gender tags
Apply 015_migrate_legacy_gender_labels.sql after 014. The original registry used pipe-delimited male/female tags rather than just M/F. Complete standalone gender tokens move into the separate gender field, preserving existing non-empty gender selections and unrelated tags. Both labels on a previously unspecified player are flagged for review. History triggers record the changes. The constraint and application validation also reserve the full-word labels. Safe to rerun; no players are created or deleted.
