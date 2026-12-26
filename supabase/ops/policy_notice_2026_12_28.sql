-- The quiet Activity notice about the Privacy Policy of 28 December 2026.
-- Not a migration: run by hand, after the policy is live on the web and before
-- the database step, each run with the founder's yes and that day's number.
--
-- Quiet: metadata.quiet makes send-push stand down, and no digest reads this
-- kind. One row a person for good: the fixed source id meets the unique index,
-- so a second run adds only who is missing. Each row still calls the push
-- function once (it answers "in_app_only"), hence the batches.
--
-- Signed by Hockia's own brand account, so Activity draws its logo, also in the
-- apps already installed. If there is not exactly one such account it stops with
-- 'invalid input syntax for type uuid: "stop: N Hockia accounts"' and adds nothing.
--
-- 1. Count (change nothing):
--      SELECT count(*) FROM (<the SELECT below without LIMIT>) x;
-- 2. The founder's row first: add AND p.id = '<their id>'.
-- 3. Then this, again and again until it adds 0.
-- Way back: DELETE FROM public.profile_notifications
--            WHERE source_entity_id = '20261228-0000-4000-8000-000000000001';
WITH hockia AS MATERIALIZED (
  SELECT (CASE WHEN count(*) = 1 THEN min(b.id::text) ELSE 'stop: ' || count(*) || ' Hockia accounts' END)::uuid AS id
    FROM public.profiles b
   WHERE b.role = 'brand' AND b.full_name = 'HOCKIA'
     AND NOT coalesce(b.is_blocked, false) AND NOT coalesce(b.is_test_account, false)
)
INSERT INTO public.profile_notifications
  (recipient_profile_id, actor_profile_id, kind, source_entity_id, target_url, metadata)
SELECT p.id, hockia.id, 'system_announcement', '20261228-0000-4000-8000-000000000001', '/privacy-policy',
       jsonb_build_object('notice', 'privacy_policy_2026_12_28', 'quiet', true) ||
       CASE WHEN p.ui_language = 'es' THEN jsonb_build_object(
         'title', 'Actualizamos la Política de privacidad',
         'summary', 'Ahora explica qué guardamos hasta 12 meses para proteger a los miembros, aunque se elimine la cuenta: los reportes y una copia de las oportunidades que revisamos o quitamos. En casos graves, puede ser más tiempo. También explica cómo detectamos el spam y qué datos de actividad ve nuestro equipo. Léela en inhockia.com/privacy-policy')
       ELSE jsonb_build_object(
         'title', 'We''ve updated our Privacy Policy',
         'summary', 'It now explains what we keep for up to 12 months to protect members, even after an account is deleted: reports and a copy of opportunities we review or remove. In serious cases, it may be longer. It also explains how we detect spam and which activity counts our team can see. Read it at inhockia.com/privacy-policy')
       END
  FROM public.profiles p CROSS JOIN hockia
 WHERE p.onboarding_completed
   AND NOT coalesce(p.is_blocked, false)
   AND p.frozen_minor_at IS NULL
   AND NOT coalesce(p.is_test_account, false)
   AND NOT EXISTS (SELECT 1 FROM public.profile_notifications n
                    WHERE n.recipient_profile_id = p.id AND n.kind = 'system_announcement'
                      AND n.source_entity_id = '20261228-0000-4000-8000-000000000001')
 ORDER BY p.created_at
 LIMIT 100
ON CONFLICT DO NOTHING;
