CREATE TABLE IF NOT EXISTS public.backup_outbox (
  order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
  order_code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_attempt_at timestamptz,
  synced_at timestamptz,
  last_error_code text
);

CREATE INDEX IF NOT EXISTS backup_outbox_pending_idx
  ON public.backup_outbox (created_at)
  WHERE synced_at IS NULL;

CREATE TABLE IF NOT EXISTS public.backup_webhook_config (
  id integer PRIMARY KEY CHECK (id = 1),
  secret text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.backup_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_webhook_config ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.backup_outbox FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.backup_webhook_config FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON TABLE public.backup_outbox TO service_role;
GRANT SELECT ON TABLE public.backup_webhook_config TO service_role;

CREATE OR REPLACE FUNCTION public.enqueue_order_backup()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  INSERT INTO public.backup_outbox (order_id, order_code)
  VALUES (NEW.id, NEW.order_code)
  ON CONFLICT (order_id) DO UPDATE
  SET order_code = EXCLUDED.order_code,
      created_at = now(),
      attempts = 0,
      last_attempt_at = NULL,
      synced_at = NULL,
      last_error_code = NULL;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enqueue_order_backup() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_order_backup() TO service_role;

DROP TRIGGER IF EXISTS orders_enqueue_backup ON public.orders;
CREATE TRIGGER orders_enqueue_backup
AFTER INSERT OR UPDATE ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.enqueue_order_backup();

INSERT INTO public.backup_outbox (order_id, order_code)
SELECT id, order_code FROM public.orders
ON CONFLICT (order_id) DO NOTHING;
