create or replace function public.admin_order_summary()
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select jsonb_build_object(
    'orders_total', count(*),
    'pending_orders', count(*) filter (where status in ('pending_review', 'pending')),
    'processing_orders', count(*) filter (where status in ('confirmed', 'processing', 'shipped')),
    'delivered_orders', count(*) filter (where status = 'delivered'),
    'cancelled_orders', count(*) filter (where status = 'cancelled'),
    'non_cancelled_total_toman', coalesce(sum(total_toman) filter (where status <> 'cancelled'), 0),
    'orders_last_30_days', count(*) filter (where created_at >= now() - interval '30 days')
  )
  from public.orders;
$$;

revoke all on function public.admin_order_summary() from public;
revoke all on function public.admin_order_summary() from anon;
grant execute on function public.admin_order_summary() to authenticated;
