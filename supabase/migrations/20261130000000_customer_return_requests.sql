create table if not exists public.return_requests (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (char_length(reason) between 3 and 80),
  details text not null default '' check (char_length(details) <= 1000),
  status text not null default 'pending_review'
    check (status in ('pending_review', 'approved', 'rejected', 'received', 'refunded', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint return_requests_one_per_order unique (order_id, user_id)
);

create index if not exists return_requests_created_at_idx
  on public.return_requests (created_at desc);

create index if not exists return_requests_user_created_at_idx
  on public.return_requests (user_id, created_at desc);

alter table public.return_requests enable row level security;

drop policy if exists "Customers and admins can read return requests" on public.return_requests;
create policy "Customers and admins can read return requests"
  on public.return_requests for select to authenticated
  using (
    user_id = (select auth.uid())
    or lower(coalesce((select auth.jwt() ->> 'email'), '')) = 'abbasmoradi554@gmail.com'
  );

drop policy if exists "Customers can request returns for delivered orders" on public.return_requests;
create policy "Customers can request returns for delivered orders"
  on public.return_requests for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.orders o
      where o.id = order_id
        and o.user_id = (select auth.uid())
        and o.status = 'delivered'
    )
  );

drop policy if exists "Admins can update return requests" on public.return_requests;
create policy "Admins can update return requests"
  on public.return_requests for update to authenticated
  using (lower(coalesce((select auth.jwt() ->> 'email'), '')) = 'abbasmoradi554@gmail.com')
  with check (lower(coalesce((select auth.jwt() ->> 'email'), '')) = 'abbasmoradi554@gmail.com');

revoke all on public.return_requests from anon;
revoke all on public.return_requests from public;
grant select, insert, update on public.return_requests to authenticated;
