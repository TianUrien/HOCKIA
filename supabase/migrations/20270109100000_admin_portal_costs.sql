-- New admin portal: "Gastos". What Hockia pays, to whom, when it renews and
-- how close each plan is to its limit.
-- THIS REPOSITORY IS PUBLIC: no amounts, plans or account details here or in
-- the tests. The list is typed by an administrator on the page.
-- Rollback: supabase/rollbacks/20270109100000_admin_portal_costs.down.sql
-- Probe: supabase/tests/security/admin_portal_costs.probe.sql

CREATE TABLE public.admin_costs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL CHECK (char_length(provider) BETWEEN 1 AND 60),
  purpose text NOT NULL DEFAULT '' CHECK (char_length(purpose) <= 100),
  amount_usd numeric(10,2) NOT NULL CHECK (amount_usd >= 0),
  period text NOT NULL CHECK (period IN ('month', 'year', 'once', 'free')),
  next_charge_on date,
  source text NOT NULL CHECK (source IN ('invoice', 'estimate', 'public_price', 'founder')),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 160),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CHECK (period <> 'free' OR amount_usd = 0)
);

-- One row per change; `confirm` says that every amount was looked at.
-- No foreign key to the cost: the history outlives it.
CREATE TABLE public.admin_cost_changes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cost_id uuid,
  provider text,
  action text NOT NULL CHECK (action IN ('add', 'edit', 'delete', 'confirm')),
  old_amount numeric(10,2), new_amount numeric(10,2),
  old_period text, new_period text,
  changed_at timestamptz NOT NULL DEFAULT now(),
  changed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);
CREATE INDEX idx_admin_cost_changes_at ON public.admin_cost_changes (changed_at);

-- Limits typed by hand, with the day they were read. Emails are not here:
-- they come from email_quota_status().
CREATE TABLE public.admin_cost_limits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  kind text NOT NULL CHECK (kind IN ('usage', 'balance')),
  used numeric(14,2) NOT NULL CHECK (used >= 0),        -- balance: spent in 30 days
  allowance numeric(14,2) NOT NULL CHECK (allowance >= 0), -- balance: what is left
  passed text NOT NULL CHECK (passed IN ('stops', 'billed', 'other')),
  cycle_start date,
  renews_on date,
  detail text NOT NULL DEFAULT '' CHECK (char_length(detail) <= 240),
  todo text NOT NULL DEFAULT '' CHECK (char_length(todo) <= 160),
  reviewed_on date NOT NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CHECK (kind = 'balance' OR allowance > 0),
  CHECK (cycle_start IS NULL OR renews_on IS NULL OR renews_on > cycle_start)
);

ALTER TABLE public.admin_costs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_cost_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_cost_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_costs, public.admin_cost_changes, public.admin_cost_limits FROM PUBLIC, anon, authenticated;

-- What a cost adds to one month. One-time and free items add nothing.
CREATE FUNCTION public.admin_cost_monthly(p_amount numeric, p_period text)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path = public
AS $$ SELECT coalesce(CASE p_period WHEN 'month' THEN p_amount WHEN 'year' THEN p_amount / 12 ELSE 0 END, 0) $$;
REVOKE ALL ON FUNCTION public.admin_cost_monthly(numeric, text) FROM PUBLIC, anon, authenticated;

-- Never a card, an invoice, an account or a key: six digits in a row, twelve
-- with spaces between, or a long word with digits in it, is refused.
CREATE FUNCTION public.admin_cost_text(p_text text)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path = public
AS $$
DECLARE v text := btrim(coalesce(p_text, ''));
BEGIN
  IF v ~ '[0-9]{6,}' OR regexp_replace(v, '[ .-]', '', 'g') ~ '[0-9]{12,}' OR v ~ '(?=[^[:space:]]*[0-9])[A-Za-z0-9_-]{20,}' THEN
    RAISE EXCEPTION 'private_number' USING ERRCODE = '22023';
  END IF;
  RETURN v;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_cost_text(text) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.admin_get_costs()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today date := (timezone('utc', now()))::date;
  v_month timestamptz := date_trunc('month', timezone('utc', now())) AT TIME ZONE 'utc';
  v_costs jsonb; v_limits jsonb; v_moves jsonb; v_emails jsonb; v_active int;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'provider', c.provider, 'purpose', c.purpose, 'amount', c.amount_usd, 'period', c.period,
           'next_on', c.next_charge_on, 'source', c.source, 'note', c.note,
           -- The last time the amount itself changed, not the note or the date.
           'before', (SELECT jsonb_build_object('amount', h.old_amount, 'period', h.old_period, 'on', (timezone('utc', h.changed_at))::date) FROM admin_cost_changes h
                       WHERE h.cost_id = c.id AND h.action = 'edit' AND (h.old_amount, h.old_period) IS DISTINCT FROM (h.new_amount, h.new_period) ORDER BY h.id DESC LIMIT 1))
           ORDER BY admin_cost_monthly(c.amount_usd, c.period) DESC, c.provider), '[]')
    INTO v_costs FROM admin_costs c;

  SELECT coalesce(jsonb_agg(to_jsonb(l) - 'updated_by' ORDER BY l.name), '[]') INTO v_limits FROM admin_cost_limits l;

  -- What moved since the month began. Null while there is no earlier month to compare with.
  IF EXISTS (SELECT 1 FROM admin_cost_changes WHERE changed_at < v_month AND action <> 'confirm') THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('provider', f.provider, 'was', admin_cost_monthly(f.old_amount, f.old_period), 'is', admin_cost_monthly(c.amount_usd, c.period))), '[]')
      INTO v_moves
      FROM (SELECT DISTINCT ON (cost_id) cost_id, coalesce(provider, '') AS provider, old_amount, old_period
              FROM admin_cost_changes WHERE changed_at >= v_month AND action <> 'confirm' ORDER BY cost_id, id) f
      LEFT JOIN admin_costs c ON c.id = f.cost_id
     WHERE admin_cost_monthly(f.old_amount, f.old_period) <> admin_cost_monthly(c.amount_usd, c.period);
  END IF;

  BEGIN v_emails := public.email_quota_status(); EXCEPTION WHEN OTHERS THEN v_emails := NULL; END;

  -- The same members "Los que más entran" counts.
  BEGIN
    SELECT count(DISTINCT e.user_id) INTO v_active
      FROM user_engagement_daily e JOIN admin_base_members() m ON m.id = e.user_id
     WHERE e.date >= v_today - 30 AND e.date < v_today;
  EXCEPTION WHEN OTHERS THEN v_active := NULL;
  END;

  RETURN jsonb_build_object('today', v_today, 'costs', v_costs, 'limits', v_limits, 'moves', v_moves, 'emails', v_emails, 'active', v_active,
    'confirmed_on', (SELECT (timezone('utc', max(changed_at)))::date FROM admin_cost_changes WHERE action = 'confirm'));
END;
$$;

-- Adds (no id) or corrects a cost. Nothing is written when nothing changed.
CREATE FUNCTION public.admin_save_cost(p_id uuid, p_cost jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old admin_costs; v_new admin_costs; v_id uuid := p_id;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;
  IF p_id IS NOT NULL THEN
    SELECT * INTO v_old FROM admin_costs WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  END IF;
  v_new.provider := admin_cost_text(p_cost->>'provider');
  v_new.purpose := admin_cost_text(p_cost->>'purpose');
  v_new.note := admin_cost_text(p_cost->>'note');
  v_new.period := p_cost->>'period';
  v_new.source := p_cost->>'source';
  v_new.amount_usd := CASE WHEN v_new.period = 'free' THEN 0 ELSE (p_cost->>'amount')::numeric END;
  v_new.next_charge_on := CASE WHEN v_new.period IN ('month', 'year') THEN (p_cost->>'next_on')::date END;

  IF p_id IS NULL THEN
    INSERT INTO admin_costs (provider, purpose, amount_usd, period, next_charge_on, source, note, updated_by)
    VALUES (v_new.provider, v_new.purpose, v_new.amount_usd, v_new.period, v_new.next_charge_on, v_new.source, v_new.note, auth.uid())
    RETURNING id INTO v_id;
  ELSIF (v_old.provider, v_old.purpose, v_old.amount_usd, v_old.period, v_old.next_charge_on, v_old.source, v_old.note)
        IS NOT DISTINCT FROM (v_new.provider, v_new.purpose, v_new.amount_usd::numeric(10,2), v_new.period, v_new.next_charge_on, v_new.source, v_new.note) THEN
    RETURN v_id;
  ELSE
    UPDATE admin_costs SET provider = v_new.provider, purpose = v_new.purpose, amount_usd = v_new.amount_usd, period = v_new.period,
           next_charge_on = v_new.next_charge_on, source = v_new.source, note = v_new.note, updated_at = now(), updated_by = auth.uid()
     WHERE id = p_id;
  END IF;
  INSERT INTO admin_cost_changes (cost_id, provider, action, old_amount, new_amount, old_period, new_period, changed_by)
  VALUES (v_id, v_new.provider, CASE WHEN p_id IS NULL THEN 'add' ELSE 'edit' END, v_old.amount_usd, v_new.amount_usd, v_old.period, v_new.period, auth.uid());
  RETURN v_id;
END;
$$;

CREATE FUNCTION public.admin_delete_cost(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_old admin_costs;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;
  DELETE FROM admin_costs WHERE id = p_id RETURNING * INTO v_old;
  IF v_old.id IS NULL THEN RETURN; END IF;
  INSERT INTO admin_cost_changes (cost_id, provider, action, old_amount, old_period, changed_by)
  VALUES (p_id, v_old.provider, 'delete', v_old.amount_usd, v_old.period, auth.uid());
END;
$$;

CREATE FUNCTION public.admin_confirm_costs()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;
  INSERT INTO admin_cost_changes (action, changed_by) VALUES ('confirm', auth.uid());
END;
$$;

-- Saving a limit means that it was read today.
CREATE FUNCTION public.admin_save_cost_limit(p_id uuid, p_limit jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today date := (timezone('utc', now()))::date; v_id uuid;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;
  INSERT INTO admin_cost_limits (id, name, kind, used, allowance, passed, cycle_start, renews_on, detail, todo, reviewed_on, updated_by)
  VALUES (coalesce(p_id, gen_random_uuid()), admin_cost_text(p_limit->>'name'), p_limit->>'kind', (p_limit->>'used')::numeric, (p_limit->>'allowance')::numeric, p_limit->>'passed',
          (p_limit->>'cycle_start')::date, (p_limit->>'renews_on')::date, admin_cost_text(p_limit->>'detail'), admin_cost_text(p_limit->>'todo'), v_today, auth.uid())
  ON CONFLICT (id) DO UPDATE SET name = excluded.name, kind = excluded.kind, used = excluded.used, allowance = excluded.allowance, passed = excluded.passed,
          cycle_start = excluded.cycle_start, renews_on = excluded.renews_on, detail = excluded.detail, todo = excluded.todo, reviewed_on = excluded.reviewed_on, updated_by = excluded.updated_by
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE FUNCTION public.admin_delete_cost_limit(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;
  DELETE FROM admin_cost_limits WHERE id = p_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_costs(), public.admin_save_cost(uuid, jsonb), public.admin_delete_cost(uuid), public.admin_confirm_costs(),
  public.admin_save_cost_limit(uuid, jsonb), public.admin_delete_cost_limit(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_costs(), public.admin_save_cost(uuid, jsonb), public.admin_delete_cost(uuid), public.admin_confirm_costs(),
  public.admin_save_cost_limit(uuid, jsonb), public.admin_delete_cost_limit(uuid) TO authenticated;
COMMENT ON FUNCTION public.admin_get_costs() IS 'New admin portal, Gastos: costs, plan limits, what moved this month and when the amounts were confirmed. Admins only.';
