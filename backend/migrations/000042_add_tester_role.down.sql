-- Testers become default users: the old constraint has no tester.
UPDATE public.users SET role = 'default' WHERE role = 'tester';
ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE public.users
ADD CONSTRAINT users_role_check CHECK (role IN ('admin', 'sentinel', 'default'));
