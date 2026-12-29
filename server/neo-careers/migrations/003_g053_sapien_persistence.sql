-- G053 isolated synthetic review migration, NOT a deployment authorization.
-- Requires 001/002 and a dedicated NOLOGIN, NOSUPERUSER, NOBYPASSRLS owner.
-- No live roles or grants are created here. DBA provisioning is separate.
BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles r WHERE r.rolname = current_user
    AND NOT r.rolsuper AND NOT r.rolbypassrls AND NOT r.rolcanlogin
    AND NOT r.rolcreaterole AND NOT r.rolcreatedb) THEN
    RAISE EXCEPTION 'G053 requires isolated least-privilege NOLOGIN owner';
  END IF;
END $$;

-- A dedicated database login maps to exactly one synthetic principal and tenant.
-- Never map an untrusted client-supplied GUC, header, JWT field or RPC argument.
CREATE TABLE neo_careers.sapien_auth_binding (
  login_role name PRIMARY KEY,
  tenant_id text NOT NULL CHECK (tenant_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  subject_id text NOT NULL CHECK (subject_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  scopes text[] NOT NULL CHECK (cardinality(scopes) BETWEEN 1 AND 16),
  active boolean NOT NULL DEFAULT false,
  UNIQUE (tenant_id, subject_id)
);
CREATE TABLE neo_careers.sapien_budgets (
  tenant_id text NOT NULL,
  budget_id text NOT NULL CHECK (budget_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  project_id text NOT NULL CHECK (project_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  ceiling_cents bigint NOT NULL CHECK (ceiling_cents BETWEEN 1 AND 9007199254740991),
  reserved_cents bigint NOT NULL DEFAULT 0 CHECK (reserved_cents >= 0 AND reserved_cents <= ceiling_cents),
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^[A-Za-z0-9_-]{1,80}$'),
  reviewer text NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id,budget_id),
  UNIQUE (tenant_id,evidence_ref),
  UNIQUE (tenant_id,budget_id,project_id)
);
CREATE TABLE neo_careers.sapien_orders (
  tenant_id text NOT NULL,
  order_id text NOT NULL CHECK (order_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  project_id text NOT NULL,
  budget_id text NOT NULL,
  backlog_ref text NOT NULL CHECK (backlog_ref ~ '^[A-Za-z0-9_-]{1,80}$'),
  program text NOT NULL CHECK (program IN ('neo-houses','neo-holy-stewards','neo-developments','neo-node-operations')),
  employer_id text NOT NULL CHECK (employer_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 140),
  description text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 4000),
  location text NOT NULL CHECK (length(btrim(location)) BETWEEN 1 AND 120),
  actor_kind text NOT NULL CHECK (actor_kind IN ('human','ai-service')),
  work_mode text NOT NULL CHECK (work_mode IN ('local','remote','hybrid')),
  engagement text NOT NULL CHECK (engagement IN ('employment','contract')),
  compensation_cents bigint NOT NULL CHECK (compensation_cents BETWEEN 1 AND 9007199254740991),
  expires_at timestamptz NOT NULL,
  creator text NOT NULL,
  reviewer text,
  review_evidence_ref text CHECK (review_evidence_ref ~ '^[A-Za-z0-9_-]{1,80}$'),
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','review-ready','cancelled')),
  synthetic boolean NOT NULL DEFAULT true CHECK (synthetic),
  publishable boolean NOT NULL DEFAULT false CHECK (NOT publishable),
  work_authorized boolean NOT NULL DEFAULT false CHECK (NOT work_authorized),
  spending_authorized boolean NOT NULL DEFAULT false CHECK (NOT spending_authorized),
  PRIMARY KEY (tenant_id,order_id),
  UNIQUE (tenant_id,project_id,backlog_ref),
  FOREIGN KEY (tenant_id,budget_id,project_id) REFERENCES neo_careers.sapien_budgets(tenant_id,budget_id,project_id),
  CHECK (actor_kind = 'human' OR (engagement='contract' AND work_mode='remote')),
  CHECK (state <> 'review-ready' OR (reviewer IS NOT NULL AND reviewer <> creator AND review_evidence_ref IS NOT NULL))
);
CREATE TABLE neo_careers.sapien_assignment_proposals (
  tenant_id text NOT NULL,
  order_id text NOT NULL,
  principal_subject text NOT NULL,
  consent_kind text NOT NULL CHECK (consent_kind IN ('human-consent','principal-ai-delegation')),
  consent_ref text NOT NULL CHECK (consent_ref ~ '^[A-Za-z0-9_-]{1,80}$'),
  state text NOT NULL DEFAULT 'review-required' CHECK (state='review-required'),
  work_authorized boolean NOT NULL DEFAULT false CHECK (NOT work_authorized),
  spending_authorized boolean NOT NULL DEFAULT false CHECK (NOT spending_authorized),
  PRIMARY KEY (tenant_id,order_id,principal_subject),
  FOREIGN KEY (tenant_id,order_id) REFERENCES neo_careers.sapien_orders(tenant_id,order_id)
);
CREATE TABLE neo_careers.sapien_completion_proposals (
  tenant_id text NOT NULL,
  order_id text NOT NULL,
  principal_subject text NOT NULL,
  evidence_ref text NOT NULL CHECK (evidence_ref ~ '^[A-Za-z0-9_-]{1,80}$'),
  state text NOT NULL DEFAULT 'review-required' CHECK (state='review-required'),
  payment_authorized boolean NOT NULL DEFAULT false CHECK (NOT payment_authorized),
  PRIMARY KEY (tenant_id,order_id,principal_subject),
  FOREIGN KEY (tenant_id,order_id,principal_subject)
    REFERENCES neo_careers.sapien_assignment_proposals(tenant_id,order_id,principal_subject)
);
CREATE TABLE neo_careers.sapien_dispatch_review (
  tenant_id text NOT NULL,
  order_id text NOT NULL,
  requested_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL DEFAULT 'review-required' CHECK (state='review-required'),
  dispatch_authorized boolean NOT NULL DEFAULT false CHECK (NOT dispatch_authorized),
  PRIMARY KEY (tenant_id,order_id),
  FOREIGN KEY (tenant_id,order_id) REFERENCES neo_careers.sapien_orders(tenant_id,order_id)
);
CREATE TABLE neo_careers.sapien_audit_events (
  tenant_id text NOT NULL,
  event_id bigint GENERATED ALWAYS AS IDENTITY,
  entity_id text NOT NULL,
  actor_subject text NOT NULL,
  action text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id,event_id)
);

-- Database identity, not SET LOCAL or a tenant_id supplied by the caller.
-- Even the function owner is subject to FORCE RLS. No role grants in migration.
ALTER TABLE neo_careers.sapien_auth_binding ENABLE ROW LEVEL SECURITY;
ALTER TABLE neo_careers.sapien_auth_binding FORCE ROW LEVEL SECURITY;
CREATE POLICY sapien_binding_self ON neo_careers.sapien_auth_binding
  FOR SELECT USING (login_role = session_user AND active);
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['sapien_budgets','sapien_orders','sapien_assignment_proposals',
    'sapien_completion_proposals','sapien_dispatch_review','sapien_audit_events'] LOOP
    EXECUTE format('ALTER TABLE neo_careers.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE neo_careers.%I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY sapien_tenant ON neo_careers.%I USING (EXISTS (SELECT 1 FROM neo_careers.sapien_auth_binding a WHERE a.login_role=session_user AND a.active AND a.tenant_id=%I.tenant_id)) WITH CHECK (EXISTS (SELECT 1 FROM neo_careers.sapien_auth_binding a WHERE a.login_role=session_user AND a.active AND a.tenant_id=%I.tenant_id))',t,t,t);
  END LOOP;
END $$;

CREATE FUNCTION neo_careers.sapien_actor(required_scope text)
RETURNS neo_careers.sapien_auth_binding
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a neo_careers.sapien_auth_binding;
BEGIN
  SELECT b.* INTO a FROM neo_careers.sapien_auth_binding b
  WHERE b.login_role=session_user AND b.active AND required_scope=ANY(b.scopes)
    AND EXISTS (SELECT 1 FROM pg_catalog.pg_roles r WHERE r.rolname=session_user
      AND NOT r.rolsuper AND NOT r.rolbypassrls AND NOT r.rolcreaterole AND NOT r.rolcreatedb);
  IF NOT FOUND THEN RAISE EXCEPTION 'access denied' USING ERRCODE='42501'; END IF;
  RETURN a;
END $$;
CREATE FUNCTION neo_careers.sapien_record_event(t text, entity text, actor text, operation text)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
  INSERT INTO neo_careers.sapien_audit_events(tenant_id,entity_id,actor_subject,action)
  VALUES(t,entity,actor,operation);
$$;
CREATE FUNCTION neo_careers.sapien_register_budget(p_budget text,p_project text,p_ceiling bigint,p_evidence text,p_expiry timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a neo_careers.sapien_auth_binding;
BEGIN
  a := neo_careers.sapien_actor('sapien:budget-review');
  IF p_expiry IS NULL OR NOT isfinite(p_expiry) OR p_expiry <= clock_timestamp() THEN RAISE EXCEPTION 'invalid expiry'; END IF;
  INSERT INTO neo_careers.sapien_budgets(tenant_id,budget_id,project_id,ceiling_cents,evidence_ref,reviewer,expires_at)
    VALUES(a.tenant_id,p_budget,p_project,p_ceiling,p_evidence,a.subject_id,p_expiry);
  PERFORM neo_careers.sapien_record_event(a.tenant_id,p_budget,a.subject_id,'budget-reviewed');
END $$;
CREATE FUNCTION neo_careers.sapien_create_order(p_order text,p_project text,p_budget text,p_backlog text,
  p_program text,p_employer text,p_title text,p_description text,p_location text,p_actor text,p_mode text,
  p_engagement text,p_cents bigint,p_expiry timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a neo_careers.sapien_auth_binding; b neo_careers.sapien_budgets;
BEGIN
  a := neo_careers.sapien_actor('sapien:order-create');
  SELECT x.* INTO b FROM neo_careers.sapien_budgets x
    WHERE x.tenant_id=a.tenant_id AND x.budget_id=p_budget AND x.project_id=p_project FOR UPDATE;
  IF NOT FOUND OR p_expiry IS NULL OR NOT isfinite(p_expiry) OR p_expiry <= clock_timestamp()
     OR p_expiry > b.expires_at OR p_cents IS NULL OR p_cents > b.ceiling_cents THEN
    RAISE EXCEPTION 'budget missing or incompatible';
  END IF;
  INSERT INTO neo_careers.sapien_orders(tenant_id,order_id,project_id,budget_id,backlog_ref,program,employer_id,
    title,description,location,actor_kind,work_mode,engagement,compensation_cents,expires_at,creator)
  VALUES(a.tenant_id,p_order,p_project,p_budget,p_backlog,p_program,p_employer,btrim(p_title),btrim(p_description),
    btrim(p_location),p_actor,p_mode,p_engagement,p_cents,p_expiry,a.subject_id);
  PERFORM neo_careers.sapien_record_event(a.tenant_id,p_order,a.subject_id,'draft-created');
END $$;
CREATE FUNCTION neo_careers.sapien_review_order(p_order text,p_evidence text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a neo_careers.sapien_auth_binding; o neo_careers.sapien_orders; b neo_careers.sapien_budgets;
BEGIN
  a := neo_careers.sapien_actor('sapien:order-review');
  SELECT x.* INTO o FROM neo_careers.sapien_orders x WHERE x.tenant_id=a.tenant_id AND x.order_id=p_order FOR UPDATE;
  IF NOT FOUND OR o.state<>'draft' OR o.creator=a.subject_id OR o.expires_at<=clock_timestamp()
    OR p_evidence IS NULL OR p_evidence !~ '^[A-Za-z0-9_-]{1,80}$' THEN RAISE EXCEPTION 'independent active draft review required'; END IF;
  SELECT x.* INTO b FROM neo_careers.sapien_budgets x WHERE x.tenant_id=a.tenant_id AND x.budget_id=o.budget_id FOR UPDATE;
  IF NOT FOUND OR b.reviewer=a.subject_id OR b.expires_at<=clock_timestamp()
    OR o.expires_at<=clock_timestamp() OR o.compensation_cents>b.ceiling_cents-b.reserved_cents THEN
    RAISE EXCEPTION 'budget exhausted, expired, or reviewer not independent';
  END IF;
  UPDATE neo_careers.sapien_budgets SET reserved_cents=reserved_cents+o.compensation_cents
    WHERE tenant_id=a.tenant_id AND budget_id=o.budget_id;
  UPDATE neo_careers.sapien_orders SET state='review-ready',reviewer=a.subject_id,review_evidence_ref=p_evidence
    WHERE tenant_id=a.tenant_id AND order_id=p_order;
  PERFORM neo_careers.sapien_record_event(a.tenant_id,p_order,a.subject_id,'order-reviewed');
END $$;
CREATE FUNCTION neo_careers.sapien_cancel_order(p_order text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a neo_careers.sapien_auth_binding; o neo_careers.sapien_orders;
BEGIN
  a := neo_careers.sapien_actor('sapien:order-review');
  SELECT x.* INTO o FROM neo_careers.sapien_orders x WHERE x.tenant_id=a.tenant_id AND x.order_id=p_order FOR UPDATE;
  IF NOT FOUND OR o.state='cancelled' OR o.creator=a.subject_id THEN RAISE EXCEPTION 'independent cancellation required'; END IF;
  IF o.state='review-ready' THEN
    UPDATE neo_careers.sapien_budgets SET reserved_cents=reserved_cents-o.compensation_cents
      WHERE tenant_id=a.tenant_id AND budget_id=o.budget_id;
  END IF;
  UPDATE neo_careers.sapien_orders SET state='cancelled' WHERE tenant_id=a.tenant_id AND order_id=p_order;
  PERFORM neo_careers.sapien_record_event(a.tenant_id,p_order,a.subject_id,'order-cancelled');
END $$;

-- All proposals and queue rows are simulated; they never authorize real work.
CREATE FUNCTION neo_careers.sapien_propose_assignment(p_order text,p_consent text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a neo_careers.sapien_auth_binding; o neo_careers.sapien_orders;
BEGIN
  a := neo_careers.sapien_actor('sapien:assignment-propose');
  SELECT x.* INTO o FROM neo_careers.sapien_orders x WHERE x.tenant_id=a.tenant_id AND x.order_id=p_order FOR UPDATE;
  IF NOT FOUND OR o.state<>'review-ready' OR o.expires_at<=clock_timestamp()
    OR a.subject_id IN (o.creator,o.reviewer) THEN RAISE EXCEPTION 'assignment not eligible'; END IF;
  INSERT INTO neo_careers.sapien_assignment_proposals(tenant_id,order_id,principal_subject,consent_kind,consent_ref)
    VALUES(a.tenant_id,p_order,a.subject_id,CASE WHEN o.actor_kind='human' THEN 'human-consent' ELSE 'principal-ai-delegation' END,p_consent);
  PERFORM neo_careers.sapien_record_event(a.tenant_id,p_order,a.subject_id,'assignment-proposed');
END $$;
CREATE FUNCTION neo_careers.sapien_propose_completion(p_order text,p_evidence text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a neo_careers.sapien_auth_binding; o neo_careers.sapien_orders;
BEGIN
  a := neo_careers.sapien_actor('sapien:completion-propose');
  SELECT x.* INTO o FROM neo_careers.sapien_orders x WHERE x.tenant_id=a.tenant_id AND x.order_id=p_order FOR UPDATE;
  IF NOT FOUND OR o.state<>'review-ready' OR o.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'completion not eligible'; END IF;
  INSERT INTO neo_careers.sapien_completion_proposals(tenant_id,order_id,principal_subject,evidence_ref)
    VALUES(a.tenant_id,p_order,a.subject_id,p_evidence);
  PERFORM neo_careers.sapien_record_event(a.tenant_id,p_order,a.subject_id,'completion-proposed');
END $$;
CREATE FUNCTION neo_careers.sapien_queue_review(p_order text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a neo_careers.sapien_auth_binding; o neo_careers.sapien_orders;
BEGIN
  a := neo_careers.sapien_actor('sapien:queue-review');
  SELECT x.* INTO o FROM neo_careers.sapien_orders x WHERE x.tenant_id=a.tenant_id AND x.order_id=p_order FOR UPDATE;
  IF NOT FOUND OR o.state<>'review-ready' OR o.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'order not review-ready'; END IF;
  INSERT INTO neo_careers.sapien_dispatch_review(tenant_id,order_id,requested_by)
    VALUES(a.tenant_id,p_order,a.subject_id);
  PERFORM neo_careers.sapien_record_event(a.tenant_id,p_order,a.subject_id,'dispatch-review-requested');
END $$;
-- Read-through projection; no persistent G049 snapshots. Never exports evidence,
-- identities, funding terms or other tenants. Expiry and cancellation checked per read.
CREATE FUNCTION neo_careers.sapien_discover(p_expected_tenant text,p_expected_subject text,p_query text DEFAULT '',p_mode text DEFAULT NULL,
  p_actor text DEFAULT NULL,p_location text DEFAULT NULL,p_limit integer DEFAULT 20,p_order text DEFAULT NULL)
RETURNS TABLE(id text,title text,description text,kind text,actor text,mode text,location text,
  source text,example boolean,publishable boolean,"workAuthorized" boolean,"spendingAuthorized" boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a neo_careers.sapien_auth_binding;
BEGIN
  a := neo_careers.sapien_actor('sapien:order-read');
  IF p_expected_tenant IS DISTINCT FROM a.tenant_id OR p_expected_subject IS DISTINCT FROM a.subject_id THEN
    RAISE EXCEPTION 'database identity mismatch' USING ERRCODE='42501';
  END IF;
  IF p_query IS NULL OR length(p_query)>200 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50
    OR (p_mode IS NOT NULL AND p_mode NOT IN ('local','remote','hybrid'))
    OR (p_actor IS NOT NULL AND p_actor NOT IN ('human','ai-service'))
    OR (p_location IS NOT NULL AND length(btrim(p_location)) NOT BETWEEN 1 AND 120)
    OR (p_order IS NOT NULL AND p_order !~ '^[A-Za-z0-9_-]{1,80}$') THEN RAISE EXCEPTION 'invalid filters'; END IF;
  RETURN QUERY SELECT o.order_id,o.title,o.description,o.engagement,o.actor_kind,o.work_mode,o.location,
    'sapien-synthetic'::text,true,false,false,false
    FROM neo_careers.sapien_orders o JOIN neo_careers.sapien_budgets b
      ON b.tenant_id=o.tenant_id AND b.budget_id=o.budget_id
    WHERE o.tenant_id=a.tenant_id AND o.state='review-ready'
      AND o.expires_at>clock_timestamp() AND b.expires_at>clock_timestamp()
      AND (p_order IS NULL OR o.order_id=p_order)
      AND (p_mode IS NULL OR o.work_mode=p_mode)
      AND (p_actor IS NULL OR o.actor_kind=p_actor)
      AND (p_location IS NULL OR lower(o.location)=lower(p_location))
      AND strpos(lower(o.title||' '||o.description),lower(p_query))>0
    ORDER BY o.order_id LIMIT p_limit;
END $$;

-- No implicit PUBLIC EXECUTE on SECURITY DEFINER functions. The migration
-- runs atomically, so there is no committed window with default execution grants.
DO $$
DECLARE p record;
BEGIN
  FOR p IN SELECT pr.oid::regprocedure AS signature
    FROM pg_catalog.pg_proc pr JOIN pg_catalog.pg_namespace n ON n.oid=pr.pronamespace
    WHERE n.nspname='neo_careers' AND pr.proname LIKE 'sapien\_%' ESCAPE '\' LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC',p.signature);
  END LOOP;
END $$;
REVOKE ALL ON neo_careers.sapien_auth_binding,neo_careers.sapien_budgets,neo_careers.sapien_orders,
  neo_careers.sapien_assignment_proposals,neo_careers.sapien_completion_proposals,
  neo_careers.sapien_dispatch_review,neo_careers.sapien_audit_events FROM PUBLIC;
REVOKE ALL ON SEQUENCE neo_careers.sapien_audit_events_event_id_seq FROM PUBLIC;
COMMIT;
