-- Rollback for 20270125100000_profile_extra_roles.sql.
-- Drops the second roles and everything that reads them. Any role a member
-- added is lost: export public.profile_extra_roles first if the door was open.
DROP FUNCTION IF EXISTS public.set_extra_role_open(boolean);
DROP FUNCTION IF EXISTS public.remove_extra_role();
DROP FUNCTION IF EXISTS public.save_extra_role(text, text, text, text, text, text, text[], text[], uuid, text, boolean);
DROP FUNCTION IF EXISTS public.get_my_extra_role();
DROP FUNCTION IF EXISTS public.get_profile_extra_roles(uuid[]);
DROP FUNCTION IF EXISTS public.two_roles_door();
DROP FUNCTION IF EXISTS public.my_roles_include(text);
DROP FUNCTION IF EXISTS public.has_role(uuid, text);
DROP TABLE IF EXISTS public.profile_extra_roles;
DELETE FROM public.app_settings WHERE key = 'two_roles_door';
