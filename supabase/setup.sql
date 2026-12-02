create table if not exists public.checklist_status (
  item_id    text primary key,
  checked    boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.pregnancy_updates (
  id          uuid primary key default gen_random_uuid(),
  week        smallint not null check (week between 1 and 42),
  exam_date   date,
  size_cm     numeric(5,1) check (size_cm >= 0),
  weight_g    integer check (weight_g >= 0),
  notes       text check (char_length(notes) <= 1000),
  photo_paths text[] not null default '{}',
  created_at  timestamptz not null default now()
);

alter table public.checklist_status  enable row level security;
alter table public.pregnancy_updates enable row level security;

grant select on public.checklist_status, public.pregnancy_updates to anon, authenticated;
grant insert, update on public.checklist_status to authenticated;
grant insert, update, delete on public.pregnancy_updates to authenticated;

create policy "leitura publica enxoval" on public.checklist_status
  for select to anon, authenticated using (true);
create policy "leitura publica gestacao" on public.pregnancy_updates
  for select to anon, authenticated using (true);

create policy "editar enxoval insert" on public.checklist_status
  for insert to authenticated with check (true);
create policy "editar enxoval update" on public.checklist_status
  for update to authenticated using (true) with check (true);
create policy "editar gestacao insert" on public.pregnancy_updates
  for insert to authenticated with check (true);
create policy "editar gestacao update" on public.pregnancy_updates
  for update to authenticated using (true) with check (true);
create policy "editar gestacao delete" on public.pregnancy_updates
  for delete to authenticated using (true);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ultrassom', 'ultrassom', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy "fotos upload" on storage.objects
  for insert to authenticated with check (bucket_id = 'ultrassom');
create policy "fotos select" on storage.objects
  for select to authenticated using (bucket_id = 'ultrassom');
create policy "fotos delete" on storage.objects
  for delete to authenticated using (bucket_id = 'ultrassom');