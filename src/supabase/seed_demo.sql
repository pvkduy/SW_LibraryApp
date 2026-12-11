-- =============================================================================
-- ShelfHelp — Supplementary Grand Demo & Robust Multi-Page Dataset Seed
--
-- Runs automatically after `seed.sql` and `seed_embeddings.sql` during
-- `supabase db reset` (configured in `src/supabase/config.toml`).
-- Never inserts or modifies `public.books` titles or covers.
-- =============================================================================

select public.seed_demo_dataset();
