begin;

alter table public.products
  add column if not exists stock_quantity integer,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists in_stock boolean not null default true,
  add column if not exists sort_order integer not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.products'::regclass and conname='products_stock_quantity_nonnegative') then
    alter table public.products add constraint products_stock_quantity_nonnegative
      check (stock_quantity is null or stock_quantity >= 0);
  end if;
end $$;

alter table public.orders
  add column if not exists user_id uuid references auth.users(id) on delete set null,
  add column if not exists shipping_toman bigint not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.orders'::regclass and conname='orders_shipping_nonnegative') then
    alter table public.orders add constraint orders_shipping_nonnegative check (shipping_toman >= 0);
  end if;
end $$;

create index if not exists orders_user_created_at_idx
  on public.orders (user_id, created_at desc) where user_id is not null;
create index if not exists products_active_sort_idx
  on public.products (active, sort_order, created_at desc);

create table if not exists public.store_content (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.store_content enable row level security;
grant select on public.store_content to anon, authenticated;
grant insert, update, delete on public.store_content to authenticated;

drop policy if exists "Public can read store content" on public.store_content;
create policy "Public can read store content" on public.store_content
  for select to anon, authenticated using (true);
drop policy if exists "Store admin can manage content" on public.store_content;
drop policy if exists "Store admin can insert content" on public.store_content;
drop policy if exists "Store admin can update content" on public.store_content;
drop policy if exists "Store admin can delete content" on public.store_content;
create policy "Store admin can insert content" on public.store_content
  for insert to authenticated
  with check (lower(coalesce((select auth.jwt() ->> 'email'),'')) = 'abbasmoradi554@gmail.com');
create policy "Store admin can update content" on public.store_content
  for update to authenticated
  using (lower(coalesce((select auth.jwt() ->> 'email'),'')) = 'abbasmoradi554@gmail.com')
  with check (lower(coalesce((select auth.jwt() ->> 'email'),'')) = 'abbasmoradi554@gmail.com');
create policy "Store admin can delete content" on public.store_content
  for delete to authenticated
  using (lower(coalesce((select auth.jwt() ->> 'email'),'')) = 'abbasmoradi554@gmail.com');

insert into public.store_content(key,value) values
('store','{"phone":"[PHONE]","email":"[EMAIL]","address":"[ADDRESS]","instagram":"[INSTAGRAM]","telegram":"[TELEGRAM]","whatsapp":""}'::jsonb),
('home','{"heroEyebrow":{"fa":"محصولات منتخب ناب استور","en":"NABSTORE curated picks"},"heroTitle":{"fa":"انتخاب‌های هوشمند برای زندگی روزمره و همراهان کوچک شما","en":"Smart picks for everyday life and your little companions"},"heroText":{"fa":"قاب و لوازم جانبی گوشی، محصولات گربه و سگ و گجت‌های کاربردی با کیفیت مناسب و قیمت رقابتی.","en":"Phone accessories, cat and dog essentials, and useful gadgets with quality and competitive prices."},"heroCta":{"fa":"مشاهده محصولات","en":"Shop products"},"heroCta2":{"fa":"ترندهای تازه","en":"Latest trends"},"promoTechTitle":{"fa":"گجت‌های ترند","en":"Trending gadgets"},"promoTechText":{"fa":"ابزارهای کاربردی و تازه","en":"Useful new gadgets"},"promoPhoneTitle":{"fa":"قاب گوشی و لوازم جانبی","en":"Phone cases & accessories"},"promoPhoneText":{"fa":"قاب، گلس، محافظ لنز و هولدر","en":"Cases, screen guards, lens protectors and holders"},"announcement":{"fa":"قیمت و موجودی نهایی پیش از تأیید سفارش توسط پشتیبانی هماهنگ می‌شود.","en":"Final price and availability are confirmed by support before order approval."}}'::jsonb),
('footer','{"about":{"fa":"ناب استور؛ فروشگاه آنلاین قاب و لوازم جانبی گوشی، محصولات گربه و سگ و گجت‌های ترند.","en":"NABSTORE — phone accessories, pet essentials and trending gadgets."},"followUs":{"fa":"ما را دنبال کنید","en":"Follow us"},"rights":{"fa":"تمامی حقوق برای ناب استور محفوظ است؛ ۱۴۰۵.","en":"All rights reserved; 2026."}}'::jsonb),
('pages','{}'::jsonb),
('faq','[{"q":{"fa":"محصولات سایت واقعی هستند؟","en":"Are the products real?"},"a":{"fa":"موجودی و قیمت نهایی هر محصول پیش از تأیید سفارش توسط پشتیبانی بررسی و اعلام می‌شود.","en":"Final availability and pricing are confirmed by support before order approval."}},{"q":{"fa":"پرداخت چگونه انجام می‌شود؟","en":"How do I pay?"},"a":{"fa":"در حال حاضر پرداخت آنلاین فعال نیست و روش پرداخت پس از تأیید سفارش هماهنگ می‌شود.","en":"Online payment is not active yet. Payment is arranged after order confirmation."}},{"q":{"fa":"هزینه ارسال چقدر است؟","en":"How much is shipping?"},"a":{"fa":"هزینه ارسال در تنظیمات فروشگاه قابل تغییر است و پیش از تأیید سفارش اعلام می‌شود.","en":"Shipping settings are editable and the final amount is confirmed before order approval."}},{"q":{"fa":"امکان بازگشت کالا وجود دارد؟","en":"Can I return an item?"},"a":{"fa":"درخواست بازگشت کالا طبق شرایط و رویه بازگشت فروشگاه بررسی می‌شود.","en":"Return requests are reviewed under the store return policy."}},{"q":{"fa":"چطور سفارشم را پیگیری کنم؟","en":"How can I track my order?"},"a":{"fa":"با شماره سفارش از طریق راه‌های ارتباطی فروشگاه پیگیری کنید.","en":"Contact the store with your order number."}}]'::jsonb),
('shipping','{"flatFeeToman":59000,"freeAboveToman":2000000,"enabled":true}'::jsonb)
on conflict (key) do nothing;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.order_claim_attempts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_started_at timestamptz not null default now(),
  attempts integer not null default 0
);
revoke all on private.order_claim_attempts from public, anon, authenticated;

create or replace function public.record_order_claim_attempt(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, private, pg_temp
as $function$
declare v_attempts integer;
begin
  if p_user_id is null then
    raise exception using errcode='22023', message='invalid_user';
  end if;
  insert into private.order_claim_attempts(user_id,window_started_at,attempts)
  values(p_user_id,now(),1)
  on conflict(user_id) do update
    set attempts=case when private.order_claim_attempts.window_started_at < now()-interval '15 minutes'
      then 1 else private.order_claim_attempts.attempts+1 end,
    window_started_at=case when private.order_claim_attempts.window_started_at < now()-interval '15 minutes'
      then now() else private.order_claim_attempts.window_started_at end
  returning attempts into v_attempts;
  return v_attempts <= 5;
end;
$function$;
revoke all on function public.record_order_claim_attempt(uuid) from public, anon, authenticated;
grant execute on function public.record_order_claim_attempt(uuid) to service_role;

create or replace function public.place_order_with_rate_limit(
  p_order_code text,
  p_customer_name text,
  p_mobile text,
  p_province text,
  p_city text,
  p_address text,
  p_postal_code text,
  p_notes text,
  p_items jsonb,
  p_total_toman bigint,
  p_shipping_toman bigint,
  p_user_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_now timestamptz := clock_timestamp();
  v_last_hour bigint;
  v_last_day bigint;
  v_product record;
  v_updated integer;
  v_order_items jsonb;
  v_subtotal bigint;
begin
  if p_shipping_toman is null or p_shipping_toman < 0 or p_total_toman is null or p_total_toman < p_shipping_toman then
    raise exception using errcode='P0001', message='invalid_order_total';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) < 1 then
    raise exception using errcode='P0001', message='invalid_order_items';
  end if;
  select coalesce(sum((value->>'lineTotal')::bigint),0) into v_subtotal
    from jsonb_array_elements(p_items);
  if v_subtotal + p_shipping_toman <> p_total_toman then
    raise exception using errcode='P0001', message='invalid_order_total';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_mobile, 0));
  select count(*) into v_last_hour from public.orders
    where mobile=p_mobile and created_at >= v_now-interval '1 hour';
  select count(*) into v_last_day from public.orders
    where mobile=p_mobile and created_at >= v_now-interval '24 hours';
  if v_last_hour >= 3 or v_last_day >= 10 then
    raise exception using errcode='P0001', message='rate_limited';
  end if;

  for v_product in
    select item.value->>'id' as product_id,
           sum((item.value->>'qty')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as item(value)
    group by item.value->>'id'
    order by item.value->>'id'
  loop
    update public.products
      set stock_quantity=case when stock_quantity is null then null else stock_quantity-v_product.quantity end,
          updated_at=now()
      where id=v_product.product_id and active=true
        and (stock_quantity is null or stock_quantity>=v_product.quantity);
    get diagnostics v_updated=row_count;
    if v_updated=0 then
      if exists(select 1 from public.products where id=v_product.product_id and active=true) then
        raise exception using errcode='P0001', message='insufficient_stock';
      else
        raise exception using errcode='P0001', message='product_not_available';
      end if;
    end if;
  end loop;

  select coalesce(
    jsonb_agg(item.value || jsonb_build_object('stock_reserved', product.stock_quantity is not null)),
    '[]'::jsonb
  ) into v_order_items
  from jsonb_array_elements(p_items) as item(value)
  join public.products product on product.id=item.value->>'id';
  if jsonb_array_length(v_order_items) <> jsonb_array_length(p_items) then
    raise exception using errcode='P0001', message='product_not_available';
  end if;

  insert into public.orders(
    order_code,customer_name,mobile,province,city,address,postal_code,notes,
    items,total_toman,shipping_toman,user_id
  ) values (
    p_order_code,p_customer_name,p_mobile,p_province,p_city,p_address,p_postal_code,
    coalesce(p_notes,''),v_order_items,p_total_toman,p_shipping_toman,p_user_id
  );
  return jsonb_build_object('order_code',p_order_code);
end;
$function$;
revoke all on function public.place_order_with_rate_limit(text,text,text,text,text,text,text,text,jsonb,bigint,bigint,uuid) from public, anon, authenticated;
grant execute on function public.place_order_with_rate_limit(text,text,text,text,text,text,text,text,jsonb,bigint,bigint,uuid) to service_role;

create or replace function public.admin_update_order_status(p_order_id uuid,p_status text)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $function$
declare
  v_order record;
  v_item record;
  v_updated integer;
begin
  if lower(coalesce(auth.jwt()->>'email','')) <> 'abbasmoradi554@gmail.com' then
    raise exception using errcode='42501', message='admin_forbidden';
  end if;
  if p_status not in ('pending_review','pending','confirmed','processing','shipped','delivered','cancelled') then
    raise exception using errcode='22023', message='invalid_order_status';
  end if;
  select id,status,items into v_order from public.orders where id=p_order_id for update;
  if not found then raise exception using errcode='P0002', message='order_not_found'; end if;

  if v_order.status is distinct from p_status then
    if jsonb_typeof(v_order.items) is distinct from 'array' then
      raise exception using errcode='22023', message='invalid_order_items';
    end if;
    if v_order.status <> 'cancelled' and p_status='cancelled' then
      for v_item in
        select value->>'id' as product_id,sum((value->>'qty')::integer)::integer as quantity
        from jsonb_array_elements(v_order.items)
        where coalesce((value->>'stock_reserved')::boolean,false)
        group by value->>'id' order by value->>'id'
      loop
        update public.products
          set stock_quantity=case when stock_quantity is null then null else stock_quantity+v_item.quantity end,
              updated_at=now()
          where id=v_item.product_id;
      end loop;
    elsif v_order.status='cancelled' and p_status <> 'cancelled' then
      for v_item in
        select value->>'id' as product_id,sum((value->>'qty')::integer)::integer as quantity
        from jsonb_array_elements(v_order.items)
        where coalesce((value->>'stock_reserved')::boolean,false)
        group by value->>'id' order by value->>'id'
      loop
        update public.products
          set stock_quantity=case when stock_quantity is null then null else stock_quantity-v_item.quantity end,
              updated_at=now()
          where id=v_item.product_id and active=true
            and (stock_quantity is null or stock_quantity>=v_item.quantity);
        get diagnostics v_updated=row_count;
        if v_updated=0 then raise exception using errcode='P0001', message='insufficient_stock'; end if;
      end loop;
    end if;
  end if;
  update public.orders set status=p_status where id=p_order_id;
  return jsonb_build_object('id',p_order_id,'status',p_status);
end;
$function$;
revoke all on function public.admin_update_order_status(uuid,text) from public,anon;
grant execute on function public.admin_update_order_status(uuid,text) to authenticated;

create or replace function public.admin_order_summary()
returns jsonb
language sql
stable
security invoker
set search_path = public
as $function$
  select jsonb_build_object(
    'orders_total',count(*),
    'pending_orders',count(*) filter(where status in ('pending_review','pending')),
    'processing_orders',count(*) filter(where status in ('confirmed','processing','shipped')),
    'delivered_orders',count(*) filter(where status='delivered'),
    'cancelled_orders',count(*) filter(where status='cancelled'),
    'non_cancelled_total_toman',coalesce(sum(total_toman) filter(where status<>'cancelled'),0),
    'orders_last_30_days',count(*) filter(where created_at>=now()-interval '30 days')
  ) from public.orders;
$function$;
revoke all on function public.admin_order_summary() from public,anon;
grant execute on function public.admin_order_summary() to authenticated;

create table if not exists public.return_requests (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check(char_length(reason) between 3 and 80),
  details text not null default '' check(char_length(details)<=1000),
  status text not null default 'pending_review'
    check(status in ('pending_review','approved','rejected','received','refunded','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint return_requests_one_per_order unique(order_id,user_id)
);
create index if not exists return_requests_created_at_idx on public.return_requests(created_at desc);
create index if not exists return_requests_user_created_at_idx on public.return_requests(user_id,created_at desc);
alter table public.return_requests enable row level security;
grant select,insert,update on public.return_requests to authenticated;
revoke all on public.return_requests from anon,public;
drop policy if exists "Customers and admins can read return requests" on public.return_requests;
create policy "Customers and admins can read return requests" on public.return_requests
  for select to authenticated using (
    user_id=(select auth.uid())
    or lower(coalesce((select auth.jwt()->>'email'),''))='abbasmoradi554@gmail.com'
  );
drop policy if exists "Customers can request returns for delivered orders" on public.return_requests;
create policy "Customers can request returns for delivered orders" on public.return_requests
  for insert to authenticated with check (
    user_id=(select auth.uid())
    and exists(select 1 from public.orders o where o.id=order_id and o.user_id=(select auth.uid()) and o.status='delivered')
  );
drop policy if exists "Admins can update return requests" on public.return_requests;
create policy "Admins can update return requests" on public.return_requests
  for update to authenticated
  using(lower(coalesce((select auth.jwt()->>'email'),''))='abbasmoradi554@gmail.com')
  with check(lower(coalesce((select auth.jwt()->>'email'),''))='abbasmoradi554@gmail.com');

drop policy if exists "NABSTORE admin can read orders" on public.orders;
drop policy if exists "Customers can read their own orders" on public.orders;
drop policy if exists "Orders readable by owner or store admin" on public.orders;
create policy "Orders readable by owner or store admin" on public.orders
  for select to authenticated using (
    (select auth.uid())=user_id
    or lower(coalesce((select auth.jwt()->>'email'),''))='abbasmoradi554@gmail.com'
  );
drop policy if exists "NABSTORE admin can update order status" on public.orders;
create policy "NABSTORE admin can update order status" on public.orders
  for update to authenticated
  using(lower(coalesce((select auth.jwt()->>'email'),''))='abbasmoradi554@gmail.com')
  with check(lower(coalesce((select auth.jwt()->>'email'),''))='abbasmoradi554@gmail.com');
grant select on public.orders to authenticated;
revoke insert,delete on public.orders from anon,authenticated;
revoke update on public.orders from anon,authenticated;
grant update(status) on public.orders to authenticated;

create or replace function public.place_order(_customer jsonb,_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_item jsonb;
  v_product record;
  v_option jsonb;
  v_options jsonb;
  v_chosen text;
  v_match text;
  v_qty integer;
  v_lines jsonb := '[]'::jsonb;
  v_total bigint := 0;
  v_code text;
  v_customer_name text;
  v_mobile text;
  v_province text;
  v_city text;
  v_address text;
  v_postal text;
  v_notes text;
begin
  if jsonb_typeof(_customer) is distinct from 'object' or jsonb_typeof(_items) is distinct from 'array'
     or jsonb_array_length(_items)<1 or jsonb_array_length(_items)>30 then
    raise exception using errcode='P0001',message='invalid_items';
  end if;
  v_customer_name:=btrim(coalesce(_customer->>'name',''));
  v_mobile:=regexp_replace(translate(coalesce(_customer->>'mobile',''),'۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩','01234567890123456789'),'[[:space:]-]','','g');
  v_province:=btrim(coalesce(_customer->>'province',''));
  v_city:=btrim(coalesce(_customer->>'city',''));
  v_address:=btrim(coalesce(_customer->>'address',''));
  v_postal:=regexp_replace(translate(coalesce(_customer->>'postalCode',''),'۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩','01234567890123456789'),'[[:space:]-]','','g');
  v_notes:=btrim(coalesce(_customer->>'notes',''));
  if char_length(v_customer_name)<2 or char_length(v_customer_name)>80
     or v_mobile !~ '^09[0-9]{9}$' or char_length(v_city)<2 or char_length(v_city)>60
     or char_length(v_address)<10 or char_length(v_address)>400 or v_postal !~ '^[0-9]{10}$'
     or char_length(v_notes)>500 then
    raise exception using errcode='P0001',message='invalid_customer';
  end if;

  for v_item in select value from jsonb_array_elements(_items) loop
    if jsonb_typeof(v_item) is distinct from 'object' then raise exception using errcode='P0001',message='invalid_items'; end if;
    v_qty:=(v_item->>'qty')::integer;
    if v_qty<1 or v_qty>20 then raise exception using errcode='P0001',message='invalid_items'; end if;
    select id,name,price,active,in_stock,options into v_product from public.products
      where id=v_item->>'id' and active=true and in_stock=true;
    if not found then raise exception using errcode='P0001',message='unavailable_product'; end if;
    v_options:='{}'::jsonb;
    for v_option in select value from jsonb_array_elements(coalesce(v_product.options,'[]'::jsonb)) loop
      v_chosen:=case when jsonb_typeof(v_item->'options')='object' then v_item->'options'->>(v_option->>'type') end;
      v_match:=null;
      if v_chosen is not null then
        select val->>'fa' into v_match from jsonb_array_elements(coalesce(v_option->'values','[]'::jsonb)) val
          where val->>'fa'=v_chosen limit 1;
        if v_match is null then raise exception using errcode='P0001',message='invalid_option'; end if;
      else
        v_match:=v_option->'values'->0->>'fa';
      end if;
      if v_match is not null then v_options:=v_options||jsonb_build_object(v_option->>'type',v_match); end if;
    end loop;
    v_lines:=v_lines||jsonb_build_array(jsonb_build_object(
      'id',v_product.id,'nameFa',coalesce(v_product.name->>'fa',v_product.id),
      'qty',v_qty,'options',v_options,'unitPrice',v_product.price,'lineTotal',v_product.price*v_qty
    ));
    v_total:=v_total+v_product.price*v_qty;
  end loop;
  v_code:='NB-'||lpad((floor(random()*100000000))::bigint::text,8,'0');
  perform public.place_order_with_rate_limit(
    v_code,v_customer_name,v_mobile,v_province,v_city,v_address,v_postal,v_notes,
    v_lines,v_total,0,null
  );
  return jsonb_build_object('code',v_code,'lines',v_lines,'total',v_total);
end;
$function$;
revoke all on function public.place_order(jsonb,jsonb) from public;
grant execute on function public.place_order(jsonb,jsonb) to anon,authenticated,service_role;

commit;
