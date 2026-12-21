-- Run only inside a dedicated, disposable, empty PostgreSQL 15+ cluster.
-- Example: psql -X -v ON_ERROR_STOP=1 -d neo_g053_test -f server/neo-careers/tests/g053_disposable_acceptance.sql
-- Requires a test superuser to SET SESSION AUTHORIZATION and provision synthetic bindings.
\set ON_ERROR_STOP on
DO $$
BEGIN
  IF current_database()<>'neo_g053_test'
    OR to_regnamespace('neo_careers') IS NOT NULL
    OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname LIKE 'g053_fixture_%') THEN
    RAISE EXCEPTION 'refusing non-disposable or previously initialized database';
  END IF;
END $$;
CREATE ROLE g053_fixture_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE g053_fixture_budget NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE g053_fixture_author NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE g053_fixture_review NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE g053_fixture_worker NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE g053_fixture_other NOLOGIN NOSUPERUSER NOBYPASSRLS;
GRANT CREATE ON DATABASE neo_g053_test TO g053_fixture_owner;
SET ROLE g053_fixture_owner;
\ir ../migrations/001_initial.sql
\ir ../migrations/002_g049_workforce_review.sql
\ir ../migrations/003_g053_sapien_persistence.sql
RESET ROLE;

DO $$
BEGIN
  IF has_function_privilege('g053_fixture_worker','neo_careers.sapien_discover(text,text,text,text,text,text,integer,text)','EXECUTE')
    OR has_table_privilege('g053_fixture_worker','neo_careers.sapien_orders','SELECT') THEN
    RAISE EXCEPTION 'unexpected default privileges';
  END IF;
END $$;
-- Privileged bootstrap explicitly limited to this throwaway cluster.
INSERT INTO neo_careers.sapien_auth_binding(login_role,tenant_id,subject_id,scopes,active) VALUES
 ('g053_fixture_budget','houston','budget',ARRAY['sapien:budget-review','sapien:order-review'],true),
 ('g053_fixture_author','houston','author',ARRAY['sapien:order-create','sapien:order-review'],true),
 ('g053_fixture_review','houston','review',ARRAY['sapien:order-review','sapien:queue-review'],true),
 ('g053_fixture_worker','houston','worker',ARRAY['sapien:order-read','sapien:assignment-propose','sapien:completion-propose'],true),
 ('g053_fixture_other','austin','other',ARRAY['sapien:order-read','sapien:assignment-propose'],true);
GRANT USAGE ON SCHEMA neo_careers TO g053_fixture_budget,g053_fixture_author,g053_fixture_review,g053_fixture_worker,g053_fixture_other;
GRANT EXECUTE ON FUNCTION neo_careers.sapien_register_budget(text,text,bigint,text,timestamptz) TO g053_fixture_budget;
GRANT EXECUTE ON FUNCTION neo_careers.sapien_create_order(text,text,text,text,text,text,text,text,text,text,text,text,bigint,timestamptz) TO g053_fixture_author;
GRANT EXECUTE ON FUNCTION neo_careers.sapien_review_order(text,text) TO g053_fixture_budget,g053_fixture_author,g053_fixture_review;
GRANT EXECUTE ON FUNCTION neo_careers.sapien_cancel_order(text),neo_careers.sapien_queue_review(text) TO g053_fixture_review;
GRANT EXECUTE ON FUNCTION neo_careers.sapien_discover(text,text,text,text,text,text,integer,text),neo_careers.sapien_propose_assignment(text,text) TO g053_fixture_worker,g053_fixture_other;
GRANT EXECUTE ON FUNCTION neo_careers.sapien_propose_completion(text,text) TO g053_fixture_worker;

SET SESSION AUTHORIZATION g053_fixture_budget;
SELECT neo_careers.sapien_register_budget('b1','p1',10000,'budget-fixture',clock_timestamp()+interval '1 day');
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION g053_fixture_author;
SELECT neo_careers.sapien_create_order('o1','p1','b1','backlog1','neo-houses','example-employer','Fixture one','Test only','Houston, TX','human','local','contract',6000,clock_timestamp()+interval '1 hour');
SELECT neo_careers.sapien_create_order('o2','p1','b1','backlog2','neo-node-operations','example-employer','Fixture two','Test only','Houston, TX','ai-service','remote','contract',6000,clock_timestamp()+interval '1 hour');
DO $$
BEGIN
  BEGIN
    PERFORM neo_careers.sapien_review_order('o1','review-proof');
    RAISE EXCEPTION 'unexpected success';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'independent active draft review required' THEN RAISE; END IF;
  END;
END $$;
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION g053_fixture_budget;
DO $$
BEGIN
  BEGIN
    PERFORM neo_careers.sapien_review_order('o1','review-proof');
    RAISE EXCEPTION 'unexpected success';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'budget exhausted,%' THEN RAISE; END IF;
  END;
END $$;
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION g053_fixture_review;
SELECT neo_careers.sapien_review_order('o1','review-proof');
SELECT neo_careers.sapien_queue_review('o1');
DO $$
BEGIN
  BEGIN
    PERFORM neo_careers.sapien_review_order('o2','review-proof');
    RAISE EXCEPTION 'unexpected success';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'budget exhausted,%' THEN RAISE; END IF;
  END;
END $$;
RESET SESSION AUTHORIZATION;

SET SESSION AUTHORIZATION g053_fixture_other;
-- Fake a tenant context; this cannot alter actual session_user.
SELECT set_config('neo.tenant_id','houston',false);
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM neo_careers.sapien_discover('austin','other')) THEN
    RAISE EXCEPTION 'tenant leak';
  END IF;
  BEGIN
    PERFORM * FROM neo_careers.sapien_discover('houston','worker');
    RAISE EXCEPTION 'unexpected identity match';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM neo_careers.sapien_propose_assignment('o1','consent');
    RAISE EXCEPTION 'unexpected success';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'assignment not eligible' THEN RAISE; END IF;
  END;
END $$;
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION g053_fixture_worker;
DO $$
BEGIN
  IF (SELECT count(*) FROM neo_careers.sapien_discover('houston','worker'))<>1 THEN RAISE EXCEPTION 'incorrect projection'; END IF;
  IF EXISTS(SELECT 1 FROM neo_careers.sapien_discover('houston','worker') WHERE publishable OR "workAuthorized" OR "spendingAuthorized") THEN RAISE EXCEPTION 'unsafe projection'; END IF;
  BEGIN
    PERFORM neo_careers.sapien_propose_completion('o1','completion-fixture');
    RAISE EXCEPTION 'unexpected completion';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  BEGIN
    PERFORM * FROM neo_careers.sapien_orders;
    RAISE EXCEPTION 'unexpected direct table access';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
SELECT neo_careers.sapien_propose_assignment('o1','consent-fixture');
SELECT neo_careers.sapien_propose_completion('o1','completion-fixture');
RESET SESSION AUTHORIZATION;

SET SESSION AUTHORIZATION g053_fixture_review;
SELECT neo_careers.sapien_cancel_order('o1');
SELECT neo_careers.sapien_review_order('o2','review-two');
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION g053_fixture_worker;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM neo_careers.sapien_discover('houston','worker',p_order=>'o1')) THEN RAISE EXCEPTION 'cancelled order visible'; END IF;
  IF NOT EXISTS (SELECT 1 FROM neo_careers.sapien_discover('houston','worker',p_order=>'o2')) THEN RAISE EXCEPTION 'new order missing'; END IF;
END $$;
SELECT neo_careers.sapien_propose_assignment('o2','ai-delegation-fixture');
RESET SESSION AUTHORIZATION;

-- Privileged fixture-only timestamps simulate clock passage and verify
-- that expiry applies on a fresh read rather than on an imported snapshot.
UPDATE neo_careers.sapien_orders SET expires_at=clock_timestamp()-interval '1 second' WHERE order_id='o2';
SET SESSION AUTHORIZATION g053_fixture_worker;
DO $$
BEGIN
  IF EXISTS(SELECT 1 FROM neo_careers.sapien_discover('houston','worker')) THEN RAISE EXCEPTION 'expired projection visible'; END IF;
END $$;
RESET SESSION AUTHORIZATION;

DO $$
BEGIN
  IF (SELECT reserved_cents FROM neo_careers.sapien_budgets WHERE budget_id='b1')<>6000 THEN RAISE EXCEPTION 'wrong reservation'; END IF;
  IF NOT EXISTS(SELECT 1 FROM neo_careers.sapien_assignment_proposals WHERE order_id='o2' AND consent_kind='principal-ai-delegation' AND NOT work_authorized) THEN RAISE EXCEPTION 'invalid AI proposal'; END IF;
  IF EXISTS(SELECT 1 FROM neo_careers.sapien_completion_proposals WHERE payment_authorized)
    OR EXISTS(SELECT 1 FROM neo_careers.sapien_dispatch_review WHERE dispatch_authorized) THEN RAISE EXCEPTION 'unsafe authorization'; END IF;
  IF (SELECT count(*) FROM neo_careers.sapien_audit_events)<>10 THEN RAISE EXCEPTION 'incorrect event count'; END IF;
END $$;
-- Direct SELECT grants are temporary and test-only: exercise RLS itself,
-- rather than merely the function's explicit tenant predicate.
GRANT SELECT ON neo_careers.sapien_auth_binding,neo_careers.sapien_orders TO g053_fixture_other,g053_fixture_worker;
SET SESSION AUTHORIZATION g053_fixture_other;
DO $$
BEGIN
  IF (SELECT count(*) FROM neo_careers.sapien_auth_binding)<>1
    OR EXISTS(SELECT 1 FROM neo_careers.sapien_orders) THEN RAISE EXCEPTION 'RLS tenant leak'; END IF;
END $$;
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION g053_fixture_worker;
DO $$
BEGIN
  IF (SELECT count(*) FROM neo_careers.sapien_orders)<>2 THEN RAISE EXCEPTION 'RLS same-tenant visibility incorrect'; END IF;
END $$;
RESET SESSION AUTHORIZATION;
REVOKE SELECT ON neo_careers.sapien_auth_binding,neo_careers.sapien_orders FROM g053_fixture_other,g053_fixture_worker;

UPDATE neo_careers.sapien_auth_binding SET active=false WHERE login_role='g053_fixture_worker';
SET SESSION AUTHORIZATION g053_fixture_worker;
DO $$
BEGIN
  BEGIN
    PERFORM * FROM neo_careers.sapien_discover('houston','worker');
    RAISE EXCEPTION 'revoked principal retained';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET SESSION AUTHORIZATION;
SELECT 'G053 disposable acceptance passed' AS result;
-- Destroy the entire disposable cluster after execution. No real data or credentials.
