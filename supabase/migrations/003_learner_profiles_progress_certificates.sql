-- Migration 003: Learner Profiles, Study Progress, Quiz Attempts, Certificates & Game Stats
-- Purely additive & idempotent (safe to re-run; zero impact on existing dictionary/quiz/admin tables).
-- Rollback:
--   drop table if exists public.learner_game_stats, public.learner_certificates,
--     public.learner_quiz_attempts, public.learner_study_progress, public.learner_profiles cascade;

begin;

-- ============================================================================
-- 1. Trigger Helper (standalone-safe)
-- ============================================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
    new.updated_at := now();
    return new;
end;
$$;

revoke all on function public.set_updated_at() from public, anon, authenticated;

-- ============================================================================
-- 2. Learner Tables (5 purely additive tables keyed to auth.users(id))
-- ============================================================================

create table if not exists public.learner_profiles (
    user_id uuid primary key references auth.users(id) on delete cascade,
    email text not null default '',
    display_name text not null default 'Người học Xơ Đăng' check (char_length(display_name) <= 120),
    avatar_color text not null default '#1e7e48' check (char_length(avatar_color) <= 32),
    last_synced_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create table if not exists public.learner_study_progress (
    user_id uuid not null references auth.users(id) on delete cascade,
    topic_slug text not null check (char_length(topic_slug) between 1 and 120),
    topic_name text not null default '' check (char_length(topic_name) <= 200),
    learned_card_ids jsonb not null default '[]'::jsonb check (jsonb_typeof(learned_card_ids) = 'array'),
    total_cards integer not null default 0 check (total_cards >= 0),
    updated_at timestamptz not null default now(),
    primary key (user_id, topic_slug)
);

create table if not exists public.learner_quiz_attempts (
    id text primary key check (char_length(id) between 1 and 120),
    user_id uuid not null references auth.users(id) on delete cascade,
    topic_slug text not null default '' check (char_length(topic_slug) <= 120),
    topic_name text not null default '' check (char_length(topic_name) <= 200),
    score integer not null check (score >= 0),
    total integer not null check (total > 0),
    percent integer not null check (percent >= 0 and percent <= 100),
    duration_seconds integer not null default 0 check (duration_seconds >= 0),
    completed_at timestamptz not null default now()
);

create table if not exists public.learner_certificates (
    id text primary key check (char_length(id) between 1 and 120),
    user_id uuid not null references auth.users(id) on delete cascade,
    cert_code text not null unique check (char_length(cert_code) between 4 and 64),
    source_type text not null check (source_type in ('game', 'quiz')),
    title text not null default '' check (char_length(title) <= 200),
    student_name text not null default '' check (char_length(student_name) <= 120),
    score integer not null default 0 check (score >= 0),
    level integer not null default 1 check (level >= 0),
    metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
    issued_date text not null default '' check (char_length(issued_date) <= 40),
    issued_at timestamptz not null default now()
);

create table if not exists public.learner_game_stats (
    user_id uuid primary key references auth.users(id) on delete cascade,
    total_score integer not null default 0 check (total_score >= 0),
    best_score integer not null default 0 check (best_score >= 0),
    level integer not null default 1 check (level >= 1),
    games_played integer not null default 0 check (games_played >= 0),
    games_completed integer not null default 0 check (games_completed >= 0),
    highest_levels jsonb not null default '{}'::jsonb check (jsonb_typeof(highest_levels) = 'object'),
    recent_scores jsonb not null default '{}'::jsonb check (jsonb_typeof(recent_scores) = 'object'),
    updated_at timestamptz not null default now()
);

-- ============================================================================
-- 3. Covering Indexes
-- ============================================================================

create index if not exists idx_learner_profiles_updated
    on public.learner_profiles (updated_at desc);

create index if not exists idx_learner_study_progress_user_updated
    on public.learner_study_progress (user_id, updated_at desc);

create index if not exists idx_learner_quiz_attempts_user_completed
    on public.learner_quiz_attempts (user_id, completed_at desc);

create index if not exists idx_learner_certificates_user_issued
    on public.learner_certificates (user_id, issued_at desc);

create index if not exists idx_learner_certificates_source_issued
    on public.learner_certificates (source_type, issued_at desc);

create index if not exists idx_learner_certificates_code
    on public.learner_certificates (cert_code);

-- ============================================================================
-- 4. Updated-At Triggers
-- ============================================================================

drop trigger if exists trg_learner_profiles_set_updated_at on public.learner_profiles;
create trigger trg_learner_profiles_set_updated_at
    before update on public.learner_profiles
    for each row
    execute function public.set_updated_at();

drop trigger if exists trg_learner_study_progress_set_updated_at on public.learner_study_progress;
create trigger trg_learner_study_progress_set_updated_at
    before update on public.learner_study_progress
    for each row
    execute function public.set_updated_at();

drop trigger if exists trg_learner_game_stats_set_updated_at on public.learner_game_stats;
create trigger trg_learner_game_stats_set_updated_at
    before update on public.learner_game_stats
    for each row
    execute function public.set_updated_at();

-- ============================================================================
-- 5. Least-Privilege Grants & Row-Level Security
-- ============================================================================

alter table public.learner_profiles enable row level security;
alter table public.learner_study_progress enable row level security;
alter table public.learner_quiz_attempts enable row level security;
alter table public.learner_certificates enable row level security;
alter table public.learner_game_stats enable row level security;

revoke all on table
    public.learner_profiles,
    public.learner_study_progress,
    public.learner_quiz_attempts,
    public.learner_certificates,
    public.learner_game_stats
from public, anon, authenticated;

grant all on table
    public.learner_profiles,
    public.learner_study_progress,
    public.learner_quiz_attempts,
    public.learner_certificates,
    public.learner_game_stats
to service_role;

grant select, insert, update, delete on table
    public.learner_profiles,
    public.learner_study_progress,
    public.learner_quiz_attempts,
    public.learner_certificates,
    public.learner_game_stats
to authenticated;

-- learner_profiles policies
drop policy if exists learner_profiles_self_select on public.learner_profiles;
create policy learner_profiles_self_select on public.learner_profiles
    for select to authenticated
    using (auth.uid() = user_id);

drop policy if exists learner_profiles_self_insert on public.learner_profiles;
create policy learner_profiles_self_insert on public.learner_profiles
    for insert to authenticated
    with check (auth.uid() = user_id);

drop policy if exists learner_profiles_self_update on public.learner_profiles;
create policy learner_profiles_self_update on public.learner_profiles
    for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

drop policy if exists learner_profiles_self_delete on public.learner_profiles;
create policy learner_profiles_self_delete on public.learner_profiles
    for delete to authenticated
    using (auth.uid() = user_id);

drop policy if exists learner_profiles_admin_select on public.learner_profiles;
create policy learner_profiles_admin_select on public.learner_profiles
    for select to authenticated
    using (public.is_admin());

-- learner_study_progress policies
drop policy if exists learner_study_progress_self_select on public.learner_study_progress;
create policy learner_study_progress_self_select on public.learner_study_progress
    for select to authenticated
    using (auth.uid() = user_id);

drop policy if exists learner_study_progress_self_insert on public.learner_study_progress;
create policy learner_study_progress_self_insert on public.learner_study_progress
    for insert to authenticated
    with check (auth.uid() = user_id);

drop policy if exists learner_study_progress_self_update on public.learner_study_progress;
create policy learner_study_progress_self_update on public.learner_study_progress
    for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

drop policy if exists learner_study_progress_self_delete on public.learner_study_progress;
create policy learner_study_progress_self_delete on public.learner_study_progress
    for delete to authenticated
    using (auth.uid() = user_id);

drop policy if exists learner_study_progress_admin_select on public.learner_study_progress;
create policy learner_study_progress_admin_select on public.learner_study_progress
    for select to authenticated
    using (public.is_admin());

-- learner_quiz_attempts policies
drop policy if exists learner_quiz_attempts_self_select on public.learner_quiz_attempts;
create policy learner_quiz_attempts_self_select on public.learner_quiz_attempts
    for select to authenticated
    using (auth.uid() = user_id);

drop policy if exists learner_quiz_attempts_self_insert on public.learner_quiz_attempts;
create policy learner_quiz_attempts_self_insert on public.learner_quiz_attempts
    for insert to authenticated
    with check (auth.uid() = user_id);

drop policy if exists learner_quiz_attempts_self_update on public.learner_quiz_attempts;
create policy learner_quiz_attempts_self_update on public.learner_quiz_attempts
    for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

drop policy if exists learner_quiz_attempts_self_delete on public.learner_quiz_attempts;
create policy learner_quiz_attempts_self_delete on public.learner_quiz_attempts
    for delete to authenticated
    using (auth.uid() = user_id);

drop policy if exists learner_quiz_attempts_admin_select on public.learner_quiz_attempts;
create policy learner_quiz_attempts_admin_select on public.learner_quiz_attempts
    for select to authenticated
    using (public.is_admin());

-- learner_certificates policies
drop policy if exists learner_certificates_self_select on public.learner_certificates;
create policy learner_certificates_self_select on public.learner_certificates
    for select to authenticated
    using (auth.uid() = user_id);

drop policy if exists learner_certificates_self_insert on public.learner_certificates;
create policy learner_certificates_self_insert on public.learner_certificates
    for insert to authenticated
    with check (auth.uid() = user_id);

drop policy if exists learner_certificates_self_update on public.learner_certificates;
create policy learner_certificates_self_update on public.learner_certificates
    for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

drop policy if exists learner_certificates_self_delete on public.learner_certificates;
create policy learner_certificates_self_delete on public.learner_certificates
    for delete to authenticated
    using (auth.uid() = user_id);

drop policy if exists learner_certificates_admin_select on public.learner_certificates;
create policy learner_certificates_admin_select on public.learner_certificates
    for select to authenticated
    using (public.is_admin());

-- learner_game_stats policies
drop policy if exists learner_game_stats_self_select on public.learner_game_stats;
create policy learner_game_stats_self_select on public.learner_game_stats
    for select to authenticated
    using (auth.uid() = user_id);

drop policy if exists learner_game_stats_self_insert on public.learner_game_stats;
create policy learner_game_stats_self_insert on public.learner_game_stats
    for insert to authenticated
    with check (auth.uid() = user_id);

drop policy if exists learner_game_stats_self_update on public.learner_game_stats;
create policy learner_game_stats_self_update on public.learner_game_stats
    for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

drop policy if exists learner_game_stats_self_delete on public.learner_game_stats;
create policy learner_game_stats_self_delete on public.learner_game_stats
    for delete to authenticated
    using (auth.uid() = user_id);

drop policy if exists learner_game_stats_admin_select on public.learner_game_stats;
create policy learner_game_stats_admin_select on public.learner_game_stats
    for select to authenticated
    using (public.is_admin());

commit;
