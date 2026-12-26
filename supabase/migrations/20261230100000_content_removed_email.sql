-- The author is told by email when content comes down as "not illegal, but it
-- breaks our rules" (founder, 2026-12-26, with Legal's conditions). Extends
-- 20261229100000. Steps: docs/engineering/operations.md, "Hold one file".
--
--   * The founder gives the reason with the decision. Without one it is refused.
--   * The email goes out that day. The 30 days before the files are deleted
--     count from it, and nothing is deleted while it is still to be sent.
--   * "later" only if the authority asked in writing for silence, or if telling
--     puts someone at risk: no date runs and the case stays in "Conviene mirar".
--   * An address that takes no email: written down, and the days still count. If
--     the account is open, the same words go to Activity.
--   * A blocked account that was not told yet gets ONE email about both.
--   * Undo also withdraws the notice: a new decision writes again, with its date.

ALTER TABLE public.file_holds DROP CONSTRAINT IF EXISTS file_holds_release_rule;
ALTER TABLE public.file_holds ADD CONSTRAINT file_holds_release_rule CHECK (
    release_reason IS NULL AND release_result IS NULL
    OR (release_reason = 'authority_says_delete' AND release_result = 'delete' AND answer_date IS NOT NULL)
    OR (release_reason = 'authority_says_not_illegal' AND answer_date IS NOT NULL AND breaks_rules IS TRUE AND release_result = 'delete'
        -- No date yet: its author is told later, and the days start then.
        AND (delete_on IS NOT NULL OR original_gone IS TRUE OR state = 'waiting'))
    OR (release_reason = 'authority_says_not_illegal' AND answer_date IS NOT NULL AND breaks_rules IS FALSE
        AND (release_result = 'return' OR original_gone IS TRUE OR founder_decided IS TRUE))
    OR (release_reason = 'wrong_file' AND (release_result = 'return' OR original_gone IS TRUE OR founder_decided IS TRUE)));
ALTER TABLE public.file_holds DROP CONSTRAINT IF EXISTS file_holds_waiting;
ALTER TABLE public.file_holds ADD CONSTRAINT file_holds_waiting CHECK (state <> 'waiting' OR breaks_rules IS TRUE);

-- The author may be under 18: the day the authority was told so. Kept with the
-- case, however it ends.
ALTER TABLE public.file_holds ADD COLUMN IF NOT EXISTS authority_told_on date;

-- One row per decision. Goes with its hold, 12 months after the answer.
CREATE TABLE IF NOT EXISTS public.file_hold_notices (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hold_id          uuid NOT NULL REFERENCES public.file_holds(id) ON DELETE CASCADE,
  profile_id       uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  content          text NOT NULL CHECK (content IN ('post', 'photo', 'video', 'cover')),
  reason_key       text NOT NULL CHECK (reason_key IN ('sexual', 'violence', 'hate', 'harassment', 'offensive', 'other')),
  terms_section    smallint NOT NULL CHECK (terms_section BETWEEN 1 AND 40),
  -- Only for "other", in the person's language.
  member_text      text,
  language         text NOT NULL CHECK (language IN ('en', 'es')),
  later_reason     text CHECK (later_reason IN ('authority_silence', 'risk')),
  later_asked_on   date,
  later_note       text,
  state            text NOT NULL CHECK (state IN ('later', 'pending', 'sending', 'sent', 'failed', 'refused', 'withheld', 'cancelled')),
  error            text,
  error_at         timestamptz,
  -- The day the founder decided to tell them.
  counted_from     date NOT NULL,
  first_attempt_on date,
  attempted_at     timestamptz,
  sent_at          timestamptz,
  resend_email_id  text,
  -- The account was closed and not told yet: this email says both.
  block_notice_id  uuid REFERENCES public.account_block_notices(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK ((reason_key = 'other') = (member_text IS NOT NULL)),
  CHECK (later_reason IS DISTINCT FROM 'authority_silence' OR later_asked_on IS NOT NULL),
  CHECK (later_reason IS DISTINCT FROM 'risk' OR later_note IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS file_hold_notices_one ON public.file_hold_notices (hold_id) WHERE state <> 'cancelled';
CREATE INDEX IF NOT EXISTS file_hold_notices_resend ON public.file_hold_notices (resend_email_id) WHERE resend_email_id IS NOT NULL;
ALTER TABLE public.file_hold_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.file_hold_notices FROM PUBLIC, anon, authenticated, service_role;

-- Nobody writes to an author who may be under 18 (Legal, 2026-12-26): the
-- account is frozen as a minor's, or hidden because no birth date was
-- confirmed. NULL: an adult, or the account is gone.
CREATE OR REPLACE FUNCTION public.file_hold_author_minor(p_profile_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE WHEN p.frozen_minor_at IS NOT NULL THEN 'under_18'
              WHEN public.profile_is_uncontactable(false, NULL, p.role, p.date_of_birth, p.dob_required_since) THEN 'age_not_confirmed' END
    FROM profiles p WHERE p.id = p_profile_id
$$;
REVOKE ALL ON FUNCTION public.file_hold_author_minor(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_author_minor(uuid) TO service_role;

-- The section each reason breaks. Read against the live Terms, 2026-12-25; when
-- they are renumbered, change this one place.
CREATE OR REPLACE FUNCTION public.file_hold_notice_start(p_hold_id uuid, p_notice jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  h file_holds;
  v_lang text;
  v_key text := p_notice->>'reason';
  v_text text := nullif(btrim(coalesce(p_notice->>'text', '')), '');
  v_note text := nullif(btrim(coalesce(p_notice->>'note', '')), '');
  v_later text := p_notice->>'later';
  v_minor text;
  v_section int;
BEGIN
  SELECT * INTO h FROM file_holds x WHERE x.id = p_hold_id;
  v_minor := file_hold_author_minor(h.account_id);
  SELECT CASE WHEN p.ui_language = 'es' THEN 'es' ELSE 'en' END INTO v_lang FROM profiles p WHERE p.id = h.account_id;
  IF v_key IS NULL OR v_key NOT IN ('sexual', 'violence', 'hate', 'harassment', 'offensive', 'other') THEN
    RAISE EXCEPTION 'Its author is told why (notice.reason): sexual, violence, hate, harassment, offensive or other. "sexual" only if it is sexually explicit: an ordinary photo of a minor never gets it';
  END IF;
  v_section := CASE v_key WHEN 'offensive' THEN 4 WHEN 'other' THEN (p_notice->>'section')::int ELSE 5 END;
  IF v_key = 'other' AND (v_text IS NULL OR char_length(v_text) NOT BETWEEN 3 AND 400 OR v_section IS NULL) THEN
    RAISE EXCEPTION 'Another reason needs its words (notice.text, 3 to 400 characters, in the person''s language: %) and its Terms section (notice.section)', coalesce(v_lang, 'en');
  END IF;
  IF v_key <> 'other' AND (v_text IS NOT NULL OR p_notice ? 'section') THEN
    RAISE EXCEPTION 'That reason already has its words and its section: leave out notice.text and notice.section';
  END IF;
  IF v_section = 9 THEN
    RAISE EXCEPTION 'The section about minors (9) is never named in an email';
  END IF;
  IF v_later IS NOT NULL AND v_later NOT IN ('authority_silence', 'risk') THEN
    RAISE EXCEPTION 'Telling them later is only for authority_silence or risk';
  END IF;
  IF v_later = 'authority_silence' AND p_notice->>'asked_on' IS NULL THEN
    RAISE EXCEPTION 'The date the authority asked for silence in writing is missing (notice.asked_on)';
  END IF;
  IF v_later = 'risk' AND (v_note IS NULL OR char_length(v_note) NOT BETWEEN 3 AND 1000) THEN
    RAISE EXCEPTION 'Say who is at risk and why (notice.note, internal)';
  END IF;
  INSERT INTO file_hold_notices (hold_id, profile_id, content, reason_key, terms_section, member_text, language, later_reason, later_asked_on, later_note, state, error, counted_from)
  VALUES (h.id, (SELECT p.id FROM profiles p WHERE p.id = h.account_id),
          CASE WHEN h.subject = 'post' THEN 'post' WHEN h.subject = 'opportunity_cover' THEN 'cover'
               WHEN EXISTS (SELECT 1 FROM file_hold_files f WHERE f.hold_id = h.id AND f.stream_uid IS NOT NULL) THEN 'video' ELSE 'photo' END,
          v_key, v_section, v_text, coalesce(v_lang, 'en'), v_later, (p_notice->>'asked_on')::date, v_note,
          CASE WHEN v_minor IS NOT NULL THEN 'withheld' WHEN v_later IS NULL THEN 'pending' ELSE 'later' END, v_minor, (now() AT TIME ZONE 'utc')::date);
END;
$$;
REVOKE ALL ON FUNCTION public.file_hold_notice_start(uuid, jsonb) FROM PUBLIC, anon, authenticated, service_role;

-- The silence ended, or the founder wants a failed one to go now.
CREATE OR REPLACE FUNCTION public.file_hold_notice_now(p_hold_id uuid, p_admin_id uuid, p_report_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  h file_holds;
BEGIN
  PERFORM assert_hold_admin(p_admin_id);
  SELECT * INTO h FROM file_holds x WHERE x.id = p_hold_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Hold not found'; END IF;
  IF h.report_id IS DISTINCT FROM p_report_id THEN RAISE EXCEPTION 'The hold belongs to another report'; END IF;
  IF h.state <> 'waiting' THEN RAISE EXCEPTION 'This hold is %: there is nobody to tell', h.state; END IF;
  UPDATE file_hold_notices
     SET counted_from = CASE WHEN state IN ('later', 'withheld') THEN (now() AT TIME ZONE 'utc')::date ELSE counted_from END,
         state = CASE WHEN state IN ('later', 'withheld') THEN 'pending' ELSE state END
   WHERE hold_id = h.id AND (state IN ('later', 'pending', 'failed')
          -- Confirmed as an adult since.
          OR (state = 'withheld' AND profile_id IS NOT NULL AND file_hold_author_minor(profile_id) IS NULL));
  IF NOT FOUND THEN
    RAISE EXCEPTION '%', CASE WHEN EXISTS (SELECT 1 FROM file_hold_notices WHERE hold_id = h.id AND state = 'withheld')
      THEN 'Its author may be under 18: nobody writes to them' ELSE 'Its author was already told, or cannot be told' END;
  END IF;
  INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, metadata)
  VALUES (p_admin_id, 'tell_author', 'file_hold', h.id, jsonb_build_object('report_id', h.report_id));
END;
$$;
REVOKE ALL ON FUNCTION public.file_hold_notice_now(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_notice_now(uuid, uuid, uuid) TO service_role;

-- Takes the row to send it. NULL: nothing to send now.
CREATE OR REPLACE FUNCTION public.file_hold_notice_claim(p_hold_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'utc')::date;
  h file_holds;
  n file_hold_notices;
  p record;
  v_block uuid;
  v_block_state text;
  v_minor text;
  v_same boolean;
BEGIN
  SELECT * INTO h FROM file_holds x WHERE x.id = p_hold_id AND x.state = 'waiting' FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO n FROM file_hold_notices x WHERE x.hold_id = h.id
     AND (x.state IN ('pending', 'failed', 'withheld') OR (x.state = 'sending' AND x.attempted_at < now() - interval '2 minutes')) FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  v_minor := file_hold_author_minor(n.profile_id);
  -- The account went away while it was withheld: still nobody to write to.
  IF v_minor IS NULL AND n.state = 'withheld' AND n.profile_id IS NULL THEN RETURN NULL; END IF;
  IF v_minor IS NOT NULL THEN
    -- Known since the decision, or only now: then the authority has to know it
    -- first, and no day runs until the founder decides again.
    IF n.state <> 'withheld' THEN
      UPDATE file_hold_notices SET state = 'withheld', error = v_minor, error_at = NULL WHERE id = n.id;
    END IF;
    IF h.authority_told_on IS NULL THEN UPDATE file_holds SET delete_on = NULL WHERE id = h.id; END IF;
    RETURN NULL;
  END IF;
  -- An adult after all, but the authority asked for silence, or someone is at
  -- risk: that still holds. No day runs until "notify".
  IF n.state = 'withheld' AND n.later_reason IS NOT NULL THEN
    UPDATE file_hold_notices SET state = 'later', error = NULL WHERE id = n.id;
    UPDATE file_holds SET delete_on = NULL WHERE id = h.id;
    RETURN NULL;
  END IF;
  -- It may have left already: sent again with the same words and the same date.
  v_same := h.delete_on IS NOT NULL AND (n.state = 'sending' OR (n.state = 'failed' AND n.error = 'unknown'));

  SELECT x.id, x.role, coalesce(x.is_blocked, false) AND x.frozen_minor_at IS NULL AS blocked INTO p FROM profiles x WHERE x.id = n.profile_id;
  IF p.blocked THEN
    SELECT x.id, block_email_shown_state(x.email_state, x.email_attempted_at) INTO v_block, v_block_state
      FROM account_block_notices x WHERE x.profile_id = p.id AND x.lifted_at IS NULL FOR UPDATE;
    IF v_block_state = 'sending' THEN RETURN NULL; END IF;
    -- One email about both only if the account was closed without telling them
    -- on purpose, or this same email is being repeated. The block's own email
    -- has its own reason and its own way to go again.
    IF v_block_state <> 'none' AND NOT (v_block IS NOT DISTINCT FROM n.block_notice_id AND v_block_state = 'failed') THEN v_block := NULL; END IF;
    IF v_block IS NOT NULL THEN
      UPDATE account_block_notices SET email_state = 'sending', email_attempted_at = now(), email_error = NULL, email_error_at = NULL WHERE id = v_block;
    END IF;
  END IF;

  IF NOT v_same THEN UPDATE file_holds SET delete_on = v_today + 30 WHERE id = h.id RETURNING * INTO h; END IF;
  UPDATE file_hold_notices SET state = 'sending', attempted_at = now(), first_attempt_on = coalesce(first_attempt_on, v_today), error = NULL, error_at = NULL,
         block_notice_id = v_block
   WHERE id = n.id;
  RETURN jsonb_build_object('notice_id', n.id, 'profile_id', p.id, 'role', p.role, 'with_account', v_block IS NOT NULL,
    'content', n.content, 'reason_key', n.reason_key, 'terms_section', n.terms_section, 'member_text', n.member_text,
    'language', n.language, 'delete_on', h.delete_on, 'sent_at', n.sent_at);
END;
$$;
REVOKE ALL ON FUNCTION public.file_hold_notice_claim(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_notice_claim(uuid) TO service_role;

-- It cannot reach them. The record says so, the days count, and an open account
-- reads the same words in Activity.
CREATE OR REPLACE FUNCTION public.file_hold_notice_refused(p_notice_id uuid, p_from date)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  n file_hold_notices;
BEGIN
  UPDATE file_hold_notices SET state = 'refused' WHERE id = p_notice_id RETURNING * INTO n;
  UPDATE file_holds SET delete_on = p_from + 30 WHERE id = n.hold_id AND state = 'waiting';
END;
$$;
REVOKE ALL ON FUNCTION public.file_hold_notice_refused(uuid, date) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.file_hold_notice_finish(p_notice_id uuid, p_sent boolean, p_error text DEFAULT NULL, p_error_at timestamptz DEFAULT NULL, p_resend_email_id text DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'utc')::date;
  n file_hold_notices;
BEGIN
  UPDATE file_hold_notices
     SET state = CASE WHEN p_sent THEN 'sent' ELSE 'failed' END,
         sent_at = CASE WHEN p_sent THEN now() ELSE sent_at END,
         resend_email_id = CASE WHEN p_sent THEN p_resend_email_id ELSE resend_email_id END,
         error = CASE WHEN p_sent THEN NULL ELSE left(coalesce(p_error, 'unknown'), 40) END,
         error_at = CASE WHEN p_sent THEN NULL ELSE p_error_at END
   WHERE id = p_notice_id AND state = 'sending' RETURNING * INTO n;
  IF NOT FOUND THEN RAISE EXCEPTION 'This notice is not being sent'; END IF;
  IF n.block_notice_id IS NOT NULL THEN
    PERFORM finish_block_email(n.block_notice_id, 'closed', p_sent, n.error, n.error_at);
  END IF;
  IF n.state = 'failed' THEN
    IF n.error IN ('bounced', 'complained', 'no_address') THEN
      -- Already stopped before this email: no attempt was possible.
      PERFORM file_hold_notice_refused(n.id, n.counted_from);
    ELSIF v_today >= n.first_attempt_on + 7 THEN
      PERFORM file_hold_notice_refused(n.id, n.first_attempt_on);
    END IF;
  END IF;
  RETURN (SELECT x.state FROM file_hold_notices x WHERE x.id = n.id);
END;
$$;
REVOKE ALL ON FUNCTION public.file_hold_notice_finish(uuid, boolean, text, timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_notice_finish(uuid, boolean, text, timestamptz, text) TO service_role;

-- It left and came back (resend-webhook). A temporary failure is sent again by
-- the nightly job.
CREATE OR REPLACE FUNCTION public.file_hold_notice_bounced(p_resend_email_id text, p_permanent boolean, p_at timestamptz)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  n file_hold_notices;
BEGIN
  UPDATE file_hold_notices SET state = 'failed', error = CASE WHEN p_permanent THEN 'bounced' ELSE 'temporary' END, error_at = p_at
   WHERE resend_email_id = p_resend_email_id AND state = 'sent' RETURNING * INTO n;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF n.block_notice_id IS NOT NULL THEN
    PERFORM finish_block_email(n.block_notice_id, 'closed', false, n.error, n.error_at);
  END IF;
  IF p_permanent THEN PERFORM file_hold_notice_refused(n.id, (n.sent_at AT TIME ZONE 'utc')::date);
  ELSIF (now() AT TIME ZONE 'utc')::date >= n.first_attempt_on + 7 THEN PERFORM file_hold_notice_refused(n.id, n.first_attempt_on);
  END IF;
  RETURN (SELECT x.id FROM file_hold_notices x WHERE x.id = n.id AND x.state = 'refused');
END;
$$;
REVOKE ALL ON FUNCTION public.file_hold_notice_bounced(text, boolean, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_notice_bounced(text, boolean, timestamptz) TO service_role;

-- The same words in Activity, written by the server function, which has them.
-- Only for an account that is open.
CREATE OR REPLACE FUNCTION public.file_hold_notice_in_app(p_notice_id uuid, p_title text, p_summary text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_to uuid;
BEGIN
  SELECT p.id INTO v_to FROM file_hold_notices n JOIN profiles p ON p.id = n.profile_id
   WHERE n.id = p_notice_id AND n.state = 'refused' AND NOT coalesce(p.is_blocked, false) AND file_hold_author_minor(p.id) IS NULL;
  IF v_to IS NULL THEN RETURN false; END IF;
  PERFORM enqueue_notification(v_to, NULL, 'system_announcement'::profile_notification_kind, p_notice_id,
    jsonb_build_object('notice', 'content_removed_by_rules', 'title', p_title, 'summary', p_summary), NULL);
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.file_hold_notice_in_app(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_notice_in_app(uuid, text, text) TO service_role;

-- What the email says, to build the Activity notice after a refusal.
CREATE OR REPLACE FUNCTION public.file_hold_notice_words(p_notice_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object('content', n.content, 'reason_key', n.reason_key, 'terms_section', n.terms_section, 'member_text', n.member_text, 'language', n.language, 'delete_on', h.delete_on)
    FROM file_hold_notices n JOIN file_holds h ON h.id = n.hold_id WHERE n.id = p_notice_id
$$;
REVOKE ALL ON FUNCTION public.file_hold_notice_words(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_notice_words(uuid) TO service_role;

-- For the nightly job: what is still to be sent.
CREATE OR REPLACE FUNCTION public.file_hold_notices_waiting(p_limit integer DEFAULT 20)
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(array_agg(x.hold_id), '{}') FROM (
    SELECT n.hold_id FROM file_hold_notices n JOIN file_holds h ON h.id = n.hold_id
     WHERE h.state = 'waiting' AND (n.state IN ('pending', 'failed') OR (n.state = 'sending' AND n.attempted_at < now() - interval '2 minutes')
            -- Confirmed as an adult since: the normal email, and its 30 days.
            OR (n.state = 'withheld' AND n.profile_id IS NOT NULL AND file_hold_author_minor(n.profile_id) IS NULL))
     ORDER BY n.created_at LIMIT greatest(p_limit, 0)) x
$$;
REVOKE ALL ON FUNCTION public.file_hold_notices_waiting(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_notices_waiting(integer) TO service_role;

-- ---------------------------------------------------------------------------
-- The same functions as in 20261229100000, plus the notice.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.file_hold_get(p_hold_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT to_jsonb(h) || jsonb_build_object(
    'seconds_held', extract(epoch FROM now() - h.held_at)::int,
    'seconds_since_purge', extract(epoch FROM now() - h.copies_purged_at)::int,
    'still_public', file_hold_still_public(h.id),
    'author_language', (SELECT CASE WHEN p.ui_language = 'es' THEN 'es' ELSE 'en' END FROM profiles p WHERE p.id = h.account_id),
    'author_minor', file_hold_author_minor(h.account_id),
    -- Which email would go if it breaks our rules: said before deciding.
    'author_email', CASE WHEN file_hold_author_minor(h.account_id) IS NOT NULL OR file_hold_original(h.id) = 'gone' OR NOT EXISTS (SELECT 1 FROM profiles p WHERE p.id = h.account_id) THEN 'none'
                         WHEN EXISTS (SELECT 1 FROM profiles p JOIN account_block_notices b ON b.profile_id = p.id AND b.lifted_at IS NULL WHERE p.id = h.account_id AND p.is_blocked AND block_email_shown_state(b.email_state, b.email_attempted_at) = 'none') THEN 'both'
                         ELSE 'content' END,
    'notice', (SELECT jsonb_build_object('state', n.state, 'error', n.error, 'sent_at', n.sent_at, 'later', n.later_reason) FROM file_hold_notices n WHERE n.hold_id = h.id AND n.state <> 'cancelled'),
    'files', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'what', f.what, 'bucket_id', f.bucket_id, 'object_path', f.object_path, 'stream_uid', f.stream_uid,
                               'folder', coalesce(f.folder, f.hold_id), 'place', file_hold_file_place(f.id),
                               -- Already in the private bucket: a half-done attempt can be repeated.
                               'kept', f.bucket_id IS NOT NULL AND EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'held-files' AND o.name = coalesce(f.folder, f.hold_id)::text || '/' || f.id::text)) ORDER BY f.what), '[]'::jsonb)
                FROM file_hold_files f WHERE f.hold_id = h.id))
    FROM file_holds h WHERE h.id = p_hold_id
$$;
REVOKE ALL ON FUNCTION public.file_hold_get(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_get(uuid) TO service_role;

DROP FUNCTION IF EXISTS public.file_hold_release_start(uuid, uuid, uuid, text, text, date, boolean, text, boolean, uuid[]);
CREATE OR REPLACE FUNCTION public.file_hold_release_start(
  p_hold_id uuid, p_admin_id uuid, p_report_id uuid, p_result text, p_reason text,
  p_answer_date date DEFAULT NULL, p_breaks_rules boolean DEFAULT NULL, p_case_number text DEFAULT NULL,
  p_founder_decided boolean DEFAULT NULL, p_file_ids uuid[] DEFAULT NULL,
  p_notice jsonb DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  h file_holds;
  v_place text;
  v_split uuid;
  v_breaks boolean := coalesce(p_reason = 'authority_says_not_illegal' AND p_breaks_rules, false);
BEGIN
  PERFORM assert_hold_admin(p_admin_id);
  SELECT * INTO h FROM file_holds x WHERE x.id = p_hold_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Hold not found'; END IF;
  IF h.report_id IS DISTINCT FROM p_report_id THEN RAISE EXCEPTION 'The hold belongs to another report'; END IF;
  IF h.delete_on IS NOT NULL AND h.state IN ('waiting', 'releasing') THEN
    RAISE EXCEPTION 'Its files are deleted on %. To decide again, undo it first', h.delete_on;
  END IF;
  IF h.state = 'waiting' THEN RAISE EXCEPTION 'Its author was not told yet: tell them (notify), or undo it first'; END IF;
  IF h.state NOT IN ('held', 'releasing') THEN RAISE EXCEPTION 'This hold is %, not held', h.state; END IF;
  IF p_result IS NULL OR p_reason IS NULL THEN RAISE EXCEPTION 'A result and a reason are required'; END IF;
  IF p_reason IN ('authority_says_delete', 'authority_says_not_illegal') AND p_answer_date IS NULL THEN
    RAISE EXCEPTION 'answer_date is missing: the date of the authority''s written answer';
  END IF;
  IF p_reason = 'authority_says_delete' AND p_result <> 'delete' THEN RAISE EXCEPTION 'The authority says delete, so the result is delete'; END IF;
  IF p_answer_date > (now() AT TIME ZONE 'utc')::date + 1 THEN RAISE EXCEPTION 'The answer date is in the future'; END IF;
  IF p_reason = 'authority_says_not_illegal' AND p_breaks_rules IS NULL THEN
    RAISE EXCEPTION 'The founder must first say whether it breaks our rules (breaks_rules)';
  END IF;
  -- It can change the authority's answer, so it has to know first (Legal, 2026-12-26).
  IF p_reason = 'authority_says_not_illegal' AND file_hold_author_minor(h.account_id) IS NOT NULL
     AND (p_notice->>'authority_told_on' IS NULL OR (p_notice->>'authority_told_on')::date > p_answer_date
          -- Frozen after the answer: that answer did not count with it.
          OR (SELECT (p.frozen_minor_at AT TIME ZONE 'utc')::date FROM profiles p WHERE p.id = h.account_id) > p_answer_date) THEN
    RAISE EXCEPTION 'Its author may be under 18 (%). Ask the founder: does the authority know it? Only then, with an answer given after it was told, add notice.authority_told_on. If not, it stays held and the founder writes to the authority again', file_hold_author_minor(h.account_id);
  END IF;
  IF v_breaks AND p_result <> 'delete' THEN RAISE EXCEPTION 'It breaks our rules, so it does not go back: the result is delete'; END IF;

  IF p_file_ids IS NOT NULL THEN
    v_split := file_hold_split(h.id, p_admin_id, p_file_ids);
    SELECT * INTO h FROM file_holds x WHERE x.id = v_split;
  END IF;

  v_place := file_hold_original(h.id);
  -- The 30 days are for changing our mind. Its owner had already removed it:
  -- there is nothing to undo, so it is deleted today, below.
  IF v_breaks AND v_place = 'partly' THEN
    RAISE EXCEPTION 'Some of its files are still shown and some are not: ask again for each group by name (file_ids)';
  END IF;
  IF v_breaks AND v_place <> 'gone' THEN
    IF h.state <> 'held' THEN RAISE EXCEPTION 'A different release of this hold is under way'; END IF;
    PERFORM file_hold_take_down(h.id, p_admin_id);
    UPDATE file_holds
       SET state = 'waiting', release_result = 'delete', release_reason = p_reason, answer_date = p_answer_date, breaks_rules = true,
           authority_told_on = coalesce((p_notice->>'authority_told_on')::date, authority_told_on),
           -- Not told yet, on purpose: the 30 days start with the email.
           delete_on = CASE WHEN p_notice->>'later' IS NULL OR file_hold_author_minor(h.account_id) IS NOT NULL THEN (now() AT TIME ZONE 'utc')::date + 30 END, case_number = nullif(btrim(p_case_number), ''), released_by = p_admin_id
     WHERE id = h.id;
    PERFORM file_hold_notice_start(h.id, p_notice);
    INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, metadata)
    VALUES (p_admin_id, 'decide_file', 'file_hold', h.id, jsonb_build_object('report_id', h.report_id, 'reason', 'not illegal, breaks our rules', 'answer_date', p_answer_date,
                                                                               'author', CASE WHEN file_hold_author_minor(h.account_id) IS NOT NULL THEN 'not told: may be under 18' || coalesce(', and ' || (p_notice->>'later'), '') WHEN p_notice->>'later' IS NULL THEN 'told by email' ELSE 'told later: ' || (p_notice->>'later') END));
    RETURN file_hold_get(h.id);
  END IF;

  IF p_result = 'return' AND v_place <> 'there' THEN
    RAISE EXCEPTION '%', CASE v_place
      WHEN 'gone' THEN 'Its owner removed it, or the account is gone, so nothing is published again. Ask the founder: if they say so, ask again with result delete'
      WHEN 'partly' THEN 'Some of its files are still shown and some are not: ask again for each group by name (file_ids)'
      ELSE 'Something no longer shows it and the database cannot tell who removed it: it stays held until the founder decides' END;
  END IF;
  -- Deleting without the authority saying so: when there is nowhere to return
  -- it, or, if nobody can tell, on the founder's word for this case. Asked by
  -- name, never a fallback of a refused return.
  IF p_result = 'delete' AND p_reason <> 'authority_says_delete' AND v_place <> 'gone' AND NOT (v_place = 'unclear' AND coalesce(p_founder_decided, false)) THEN
    RAISE EXCEPTION '%', CASE v_place
      WHEN 'there' THEN 'It still has a place to go back to: the result is return'
      WHEN 'partly' THEN 'Some of its files are still shown and some are not: ask again for each group by name (file_ids)'
      ELSE 'The database cannot tell that its owner removed it: ask the founder. If they say to delete it, add founder_decided' END;
  END IF;
  IF p_founder_decided AND NOT (v_place = 'unclear' AND p_result = 'delete' AND p_reason <> 'authority_says_delete') THEN
    RAISE EXCEPTION 'founder_decided is only for deleting what the database cannot explain. This one is: %', v_place;
  END IF;
  IF h.state = 'releasing' AND (h.release_result, h.release_reason) IS DISTINCT FROM (p_result, p_reason) THEN
    RAISE EXCEPTION 'A different release of this hold is under way';
  END IF;
  UPDATE file_holds
     SET state = 'releasing', release_result = p_result, release_reason = p_reason, answer_date = p_answer_date,
         breaks_rules = p_breaks_rules, authority_told_on = coalesce((p_notice->>'authority_told_on')::date, authority_told_on),
         original_gone = CASE WHEN p_result = 'delete' AND p_reason <> 'authority_says_delete' AND v_place = 'gone' THEN true END,
         founder_decided = CASE WHEN p_founder_decided THEN true END,
         case_number = nullif(btrim(p_case_number), ''), released_by = p_admin_id
   WHERE id = h.id;
  RETURN file_hold_get(h.id);
END;
$$;
REVOKE ALL ON FUNCTION public.file_hold_release_start(uuid, uuid, uuid, text, text, date, boolean, text, boolean, uuid[], jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_release_start(uuid, uuid, uuid, text, text, date, boolean, text, boolean, uuid[], jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.file_hold_undo(p_hold_id uuid, p_admin_id uuid, p_report_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  h file_holds;
BEGIN
  PERFORM assert_hold_admin(p_admin_id);
  SELECT * INTO h FROM file_holds x WHERE x.id = p_hold_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Hold not found'; END IF;
  IF h.report_id IS DISTINCT FROM p_report_id THEN RAISE EXCEPTION 'The hold belongs to another report'; END IF;
  IF h.state <> 'waiting' THEN RAISE EXCEPTION 'This hold is %: there is nothing to undo', h.state; END IF;
  IF EXISTS (SELECT 1 FROM file_hold_notices n WHERE n.hold_id = h.id AND n.state = 'sending' AND n.attempted_at > now() - interval '2 minutes') THEN
    RAISE EXCEPTION 'The email is leaving right now: ask again in 2 minutes';
  END IF;
  -- Its date is no longer true. A new decision writes to them again.
  DELETE FROM profile_notifications x USING file_hold_notices n WHERE n.hold_id = h.id AND x.kind = 'system_announcement' AND x.source_entity_id = n.id;
  UPDATE file_hold_notices SET state = 'cancelled' WHERE hold_id = h.id AND state <> 'cancelled';
  UPDATE file_holds
     SET state = 'held', release_result = NULL, release_reason = NULL, answer_date = NULL, breaks_rules = NULL, delete_on = NULL,
         case_number = NULL, released_by = NULL, last_reminded_at = now()
   WHERE id = h.id;
  INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, metadata)
  VALUES (p_admin_id, 'undo_decide_file', 'file_hold', h.id, jsonb_build_object('report_id', h.report_id));
  RETURN file_hold_get(h.id);
END;
$$;
REVOKE ALL ON FUNCTION public.file_hold_undo(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_hold_undo(uuid, uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.file_holds_due(p_limit integer DEFAULT 20)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ids uuid[];
BEGIN
  -- Known only after the decision that its author may be under 18: no day runs
  -- until the authority knows it and the founder decides again.
  UPDATE file_holds h SET delete_on = NULL
   WHERE h.state = 'waiting' AND h.breaks_rules AND h.delete_on IS NOT NULL AND file_hold_author_minor(h.account_id) IS NOT NULL
     AND h.authority_told_on IS NULL;
  SELECT array_agg(x.id) INTO v_ids FROM (
    SELECT h.id FROM file_holds h WHERE h.state IN ('waiting', 'releasing') AND h.breaks_rules AND h.delete_on <= (now() AT TIME ZONE 'utc')::date
       -- Never before its author was told, or could not be.
       AND NOT EXISTS (SELECT 1 FROM file_hold_notices n WHERE n.hold_id = h.id AND (n.state IN ('later', 'pending', 'sending', 'failed')
                          OR (n.state = 'withheld' AND n.profile_id IS NOT NULL AND file_hold_author_minor(n.profile_id) IS NULL)))
     ORDER BY h.delete_on LIMIT greatest(p_limit, 0) FOR UPDATE SKIP LOCKED) x;
  UPDATE file_holds SET state = 'releasing' WHERE id = ANY (v_ids);
  RETURN (SELECT coalesce(jsonb_agg(file_hold_get(i)), '[]'::jsonb) FROM unnest(v_ids) i);
END;
$$;
REVOKE ALL ON FUNCTION public.file_holds_due(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.file_holds_due(integer) TO service_role;

-- Its author was not told yet: the case is not over, so it is still reminded
-- and still in "Conviene mirar".
CREATE OR REPLACE FUNCTION public.queue_file_hold_reminders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_recipient text;
  v_n integer := 0;
  h record;
BEGIN
  SELECT value INTO v_recipient FROM app_settings WHERE key = 'admin_digest_email';
  IF coalesce(v_recipient, '') = '' THEN RETURN 0; END IF;
  FOR h IN
    SELECT x.id, x.report_id, x.held_at,
           -- What is missing: an answer of the authority, or telling the person.
           (SELECT n.later_reason FROM file_hold_notices n WHERE n.hold_id = x.id AND n.state = 'later') AS tell FROM file_holds x
     WHERE x.state IN ('holding', 'held', 'releasing', 'waiting') AND x.delete_on IS NULL AND coalesce(x.last_reminded_at, x.held_at) <= now() - interval '30 days'
       FOR UPDATE
  LOOP
    INSERT INTO admin_digest_queue (recipient, payload)
    VALUES (v_recipient, jsonb_build_object('kind', 'file_hold_reminder', 'tell', h.tell, 'report_id', h.report_id, 'held_since', h.held_at,
                                            -- Which reminder it is: 30, 60, 90. The same text twice would be folded away in the inbox.
                                            'days', floor(extract(epoch FROM now() - h.held_at) / 2592000)::int * 30));
    UPDATE file_holds SET last_reminded_at = now() WHERE id = h.id;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.queue_file_hold_reminders() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_get_file_holds()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;
  SELECT jsonb_build_object('cases', count(*), 'oldest_at', min(h.held_at), 'report_id', (array_agg(h.report_id ORDER BY h.held_at))[1])
    INTO v FROM file_holds h WHERE h.state IN ('holding', 'held', 'releasing', 'waiting') AND h.delete_on IS NULL;
  RETURN v;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_get_file_holds() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_file_holds() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_get_report_detail(p_report_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  v_place text;
  v_target jsonb;
  v_takedown boolean := false;
  v_preview jsonb;
  v_content jsonb;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  SELECT * INTO r FROM user_reports x WHERE x.id = p_report_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Report not found';
  END IF;
  v_place := admin_report_place(r.content_type, r.reason);

  SELECT jsonb_build_object('id', p.id, 'name', p.full_name, 'role', p.role,
                            'blocked', coalesce(p.is_blocked, false), 'frozen', p.frozen_minor_at IS NOT NULL)
    INTO v_target FROM profiles p WHERE p.id = r.target_id;

  -- Content an admin can hide from here: an excerpt of its text and where it
  -- sits, never the photo or the video itself. Gone or already hidden: no
  -- takedown. An opportunity is taken down from its own admin page, where
  -- telling the publisher is chosen case by case.
  IF v_place = 'post' AND r.content_id IS NOT NULL
     AND r.content_type IN ('post', 'comment', 'profile_comment', 'feed_item', 'feed_item_comment', 'video') THEN
    v_preview := public.admin_content_preview(r.content_type, r.content_id);
    IF coalesce((v_preview->>'found')::boolean, false) THEN
      v_content := jsonb_build_object(
        'found', true,
        'excerpt', v_preview->>'excerpt',
        'post_id', v_preview->'post_id',
        'profile_id', v_preview->'context_profile_id',
        'profile_role', v_preview->'context_profile_role',
        'hidden', (v_preview->>'takedown_id') IS NOT NULL,
        -- Hiding a post deletes its photos 30 days later: the sheet says so.
        'has_photos', r.content_type = 'post' AND EXISTS (
          SELECT 1 FROM user_posts up WHERE up.id = r.content_id
             AND jsonb_typeof(up.images) = 'array' AND jsonb_array_length(up.images) > 0));
      v_takedown := (v_preview->>'takedown_id') IS NULL;
    ELSE
      v_content := jsonb_build_object('found', false);
    END IF;
  END IF;

  INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, metadata)
  VALUES (auth.uid(), 'open_report', 'report', p_report_id, jsonb_build_object('place', v_place));

  RETURN jsonb_build_object(
    'id', r.id, 'category', r.category, 'place', v_place, 'status', r.status,
    'serious', admin_report_is_serious(r.category),
    'created_at', r.created_at, 'reviewed_at', r.reviewed_at, 'admin_note', r.admin_note,
    'words', btrim(regexp_replace(r.reason, '^\[(Chat|Offer) [0-9a-fA-F-]{8,}\]\s*', '')),
    'content_type', r.content_type,
    'content_id', CASE WHEN v_place IN ('post', 'opportunity') THEN r.content_id END,
    'content', v_content,
    'target', v_target,
    'target_deleted', (r.target_deleted_at IS NOT NULL OR v_target IS NULL),
    'reporter_deleted', (r.reporter_deleted_at IS NOT NULL OR r.reporter_id IS NULL),
    'can_block', (v_target IS NOT NULL AND NOT coalesce((v_target->>'blocked')::boolean, false) AND r.target_id <> auth.uid()),
    'can_takedown', v_takedown,
    'held_since', public.report_held_since(r.id),
    -- Some files still wait for an answer; others already have a deletion date.
    'held_open', EXISTS (SELECT 1 FROM file_holds h WHERE h.report_id = r.id AND h.state IN ('holding', 'held', 'releasing', 'waiting') AND h.delete_on IS NULL),
    -- The profile shows another photo now, and nobody holds the reported one: the admin may ask to see it.
    'reported_photo', CASE WHEN r.content_type = 'user' AND public.report_held_since(r.id) IS NULL THEN (
      SELECT min(k.object_path) FROM reported_profile_photos k
       WHERE k.report_id = r.id AND NOT file_address_in_use('avatars', k.object_path)
         AND EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'avatars' AND o.name = k.object_path)
         AND NOT EXISTS (SELECT 1 FROM file_hold_files f WHERE f.active AND f.bucket_id = 'avatars' AND f.object_path = k.object_path)) END,
    'files_deleted_on', (SELECT min(h.delete_on) FROM file_holds h WHERE h.report_id = r.id AND h.state IN ('waiting', 'releasing'))
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_get_report_detail(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_report_detail(uuid) TO authenticated;
