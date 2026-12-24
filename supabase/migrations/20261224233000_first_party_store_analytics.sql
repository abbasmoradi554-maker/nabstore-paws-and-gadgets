begin;

create table if not exists public.analytics_events (
  id bigint generated always as identity primary key,
  session_id text not null,
  event_name text not null check (event_name in ('page_view','product_view','click','add_to_cart','checkout_start')),
  page_path text not null,
  referrer_host text,
  device_type text not null default 'unknown' check (device_type in ('mobile','tablet','desktop','unknown')),
  properties jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint analytics_session_id_format check (session_id ~ '^[0-9a-fA-F-]{36}$'),
  constraint analytics_page_path_length check (char_length(page_path) between 1 and 240),
  constraint analytics_referrer_length check (referrer_host is null or char_length(referrer_host) <= 120),
  constraint analytics_properties_size check (octet_length(properties::text) <= 1200),
  constraint analytics_properties_keys check (
    properties - array['product_id','product_name','label','element','href','action'] = '{}'::jsonb
  )
);

create index if not exists analytics_events_created_at_idx on public.analytics_events(created_at desc);
create index if not exists analytics_events_session_created_idx on public.analytics_events(session_id, created_at desc);
create index if not exists analytics_events_name_created_idx on public.analytics_events(event_name, created_at desc);

alter table public.analytics_events enable row level security;
revoke all on public.analytics_events from public;
grant insert on public.analytics_events to anon, authenticated;
grant select on public.analytics_events to authenticated;

drop policy if exists "Public can record limited analytics events" on public.analytics_events;
create policy "Public can record limited analytics events" on public.analytics_events
for insert to anon, authenticated
with check (
  event_name in ('page_view','product_view','click','add_to_cart','checkout_start')
  and char_length(page_path) between 1 and 240
  and (referrer_host is null or char_length(referrer_host) <= 120)
  and device_type in ('mobile','tablet','desktop','unknown')
  and octet_length(properties::text) <= 1200
  and properties - array['product_id','product_name','label','element','href','action'] = '{}'::jsonb
);

drop policy if exists "Only store admin can read analytics" on public.analytics_events;
create policy "Only store admin can read analytics" on public.analytics_events
for select to authenticated
using (lower(coalesce((select auth.jwt() ->> 'email'),'')) = 'abbasmoradi554@gmail.com');

create or replace function public.admin_site_analytics(p_days integer default 30)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_result jsonb;
begin
  if lower(coalesce(auth.jwt()->>'email','')) <> 'abbasmoradi554@gmail.com' then
    raise exception using errcode='42501', message='admin_forbidden';
  end if;
  if p_days not between 1 and 90 then
    raise exception using errcode='22023', message='invalid_days';
  end if;

  with filtered as materialized (
    select * from public.analytics_events
    where created_at >= now() - make_interval(days => p_days)
  ),
  totals as (
    select
      count(distinct session_id) as sessions,
      count(*) filter (where event_name='page_view') as page_views,
      count(*) filter (where event_name='click') as clicks,
      count(*) filter (where event_name='product_view') as product_views,
      count(*) filter (where event_name='add_to_cart') as add_to_cart,
      count(*) filter (where event_name='checkout_start') as checkout_starts
    from filtered
  ),
  daily as (
    select date_trunc('day', created_at)::date as day,
      count(distinct session_id) as sessions,
      count(*) filter(where event_name='page_view') as page_views,
      count(*) filter(where event_name='click') as clicks
    from filtered group by 1 order by 1
  ),
  pages as (
    select page_path, count(*) as views
    from filtered where event_name='page_view'
    group by page_path order by views desc limit 10
  ),
  clicks as (
    select coalesce(nullif(properties->>'label',''), nullif(properties->>'action',''), '(بدون عنوان)') as label,
      coalesce(nullif(properties->>'href',''), page_path) as target,
      count(*) as clicks
    from filtered where event_name='click'
    group by 1,2 order by clicks desc limit 12
  ),
  products as (
    select coalesce(nullif(properties->>'product_name',''), nullif(properties->>'product_id',''), page_path) as product,
      count(*) filter(where event_name='product_view') as views,
      count(*) filter(where event_name='add_to_cart') as add_to_cart
    from filtered where event_name in ('product_view','add_to_cart')
    group by 1 order by views desc, add_to_cart desc limit 10
  ),
  sources as (
    select coalesce(nullif(referrer_host,''),'ورود مستقیم / نامشخص') as source, count(distinct session_id) as sessions
    from filtered where event_name='page_view'
    group by 1 order by sessions desc limit 10
  ),
  devices as (
    select device_type, count(distinct session_id) as sessions
    from filtered where event_name='page_view'
    group by 1 order by sessions desc
  )
  select jsonb_build_object(
    'totals', (select to_jsonb(totals) from totals),
    'daily', coalesce((select jsonb_agg(to_jsonb(daily) order by day) from daily), '[]'::jsonb),
    'top_pages', coalesce((select jsonb_agg(to_jsonb(pages) order by views desc) from pages), '[]'::jsonb),
    'top_clicks', coalesce((select jsonb_agg(to_jsonb(clicks) order by clicks desc) from clicks), '[]'::jsonb),
    'top_products', coalesce((select jsonb_agg(to_jsonb(products) order by views desc, add_to_cart desc) from products), '[]'::jsonb),
    'sources', coalesce((select jsonb_agg(to_jsonb(sources) order by sessions desc) from sources), '[]'::jsonb),
    'devices', coalesce((select jsonb_agg(to_jsonb(devices) order by sessions desc) from devices), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$function$;

revoke all on function public.admin_site_analytics(integer) from public, anon;
grant execute on function public.admin_site_analytics(integer) to authenticated;

commit;