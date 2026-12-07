-- READ-ONLY probe for 20261207150000_deletion_and_block_reasons.sql.
SELECT CASE WHEN NOT has_table_privilege('anon', 'public.account_deletion_feedback', 'SELECT')
             AND NOT has_table_privilege('authenticated', 'public.account_deletion_feedback', 'SELECT')
             AND NOT has_table_privilege('authenticated', 'public.account_deletion_feedback', 'INSERT') THEN 'PASS' ELSE 'FAIL' END AS status,
       'no client can read or write deletion feedback' AS chk
UNION ALL SELECT CASE WHEN (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.account_deletion_feedback'::regclass) THEN 'PASS' ELSE 'FAIL' END, 'deletion feedback has RLS on'
UNION ALL SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'account_deletion_feedback' AND column_name IN ('user_id', 'profile_id', 'email', 'full_name')) THEN 'PASS' ELSE 'FAIL' END, 'deletion feedback holds no member identity'
UNION ALL SELECT CASE WHEN NOT has_function_privilege('anon', 'public.admin_get_account_deletions(integer,integer,integer,boolean)', 'EXECUTE') THEN 'PASS' ELSE 'FAIL' END, 'anon cannot read deletions'
UNION ALL SELECT CASE WHEN position('is_platform_admin' in pg_get_functiondef('public.admin_get_account_deletions(integer,integer,integer,boolean)'::regprocedure)) > 0 THEN 'PASS' ELSE 'FAIL' END, 'deletions read is admin-gated'
UNION ALL SELECT CASE WHEN NOT has_function_privilege('anon', 'public.set_block_reason(uuid,text,text)', 'EXECUTE') THEN 'PASS' ELSE 'FAIL' END, 'anon cannot set a block reason'
UNION ALL SELECT CASE WHEN position('blocker_id = auth.uid()' in pg_get_functiondef('public.set_block_reason(uuid,text,text)'::regprocedure)) > 0 THEN 'PASS' ELSE 'FAIL' END, 'a member can only set the reason on their own block'
UNION ALL SELECT CASE WHEN position('view_member_blockers' in pg_get_functiondef('public.admin_get_member_blockers(uuid)'::regprocedure)) > 0 THEN 'PASS' ELSE 'FAIL' END, 'reading who blocked is still written to the admin audit log';
