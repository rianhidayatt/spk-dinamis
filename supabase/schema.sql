-- 1. Tabel Proyek Keputusan
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null,
  description text not null default '',
  method text not null default 'SAW',
  is_public boolean not null default false,
  share_code text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Tabel Kriteria
create table if not exists public.criteria (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null,
  type text not null check (type in ('benefit', 'cost')),
  weight numeric(8,4) not null default 50 check (weight >= 0),
  sort_order integer not null default 0
);

-- 3. Tabel Alternatif
create table if not exists public.alternatives (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null,
  notes text not null default '',
  sort_order integer not null default 0
);

-- 4. Tabel Nilai Matriks Mentah
create table if not exists public.scores (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  alternative_id uuid not null references public.alternatives(id) on delete cascade,
  criteria_id uuid not null references public.criteria(id) on delete cascade,
  value numeric(14,4) not null default 0,
  unique (alternative_id, criteria_id)
);

-- Indeks agar query cepat
create index if not exists idx_projects_user on public.projects(user_id);
create index if not exists idx_projects_share on public.projects(share_code) where is_public = true;
create index if not exists idx_criteria_project on public.criteria(project_id);
create index if not exists idx_alternatives_project on public.alternatives(project_id);
create index if not exists idx_scores_project on public.scores(project_id);

-- Aktifkan Row Level Security (RLS)
alter table public.projects enable row level security;
alter table public.criteria enable row level security;
alter table public.alternatives enable row level security;
alter table public.scores enable row level security;

-- Policy PROJECTS: pemilik penuh, publik hanya boleh baca yang is_public = true
create policy "projects_select_owner_or_public"
  on public.projects for select
  using (auth.uid() = user_id or (is_public = true and share_code is not null));

create policy "projects_insert_owner"
  on public.projects for insert to authenticated
  with check (auth.uid() = user_id);

create policy "projects_update_owner"
  on public.projects for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "projects_delete_owner"
  on public.projects for delete to authenticated
  using (auth.uid() = user_id);

-- Policy CRITERIA
create policy "criteria_select_policy"
  on public.criteria for select
  using (
    exists (
      select 1 from public.projects p
      where p.id = project_id
        and (p.user_id = auth.uid() or (p.is_public = true and p.share_code is not null))
    )
  );

create policy "criteria_write_owner"
  on public.criteria for all to authenticated
  using (
    exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid())
  )
  with check (
    exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid())
  );

-- Policy ALTERNATIVES
create policy "alternatives_select_policy"
  on public.alternatives for select
  using (
    exists (
      select 1 from public.projects p
      where p.id = project_id
        and (p.user_id = auth.uid() or (p.is_public = true and p.share_code is not null))
    )
  );

create policy "alternatives_write_owner"
  on public.alternatives for all to authenticated
  using (
    exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid())
  )
  with check (
    exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid())
  );

-- Policy SCORES
create policy "scores_select_policy"
  on public.scores for select
  using (
    exists (
      select 1 from public.projects p
      where p.id = project_id
        and (p.user_id = auth.uid() or (p.is_public = true and p.share_code is not null))
    )
  );

create policy "scores_write_owner"
  on public.scores for all to authenticated
  using (
    exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid())
  )
  with check (
    exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid())
  );