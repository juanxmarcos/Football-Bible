-- Public pages now aggregate over a much larger matches table; 3 seconds is too tight when the
-- database is also busy with an import. Still bounded.
alter role anon set statement_timeout = '10s';
notify pgrst, 'reload config';
