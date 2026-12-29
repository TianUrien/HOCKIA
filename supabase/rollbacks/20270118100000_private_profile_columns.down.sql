-- Undo 20270118100000. This lets every signed-in member read these three columns
-- again: use it only if members lose their own profile, and only until fixed.
GRANT SELECT (email, contact_email, date_of_birth) ON public.profiles TO authenticated;
