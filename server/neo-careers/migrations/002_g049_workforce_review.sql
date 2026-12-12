-- G049 review draft only. Requires reviewed 001_initial.sql.
-- No grants or permissive RLS policies: service access intentionally denied.
BEGIN;
CREATE TABLE neo_careers.workforce_opportunities (
 id text PRIMARY KEY CHECK(id ~ '^[A-Za-z0-9_-]{1,80}$'),
 employer_id text NOT NULL REFERENCES neo_careers.employer_accounts(id),
 source text NOT NULL CHECK(source='synthetic'),
 source_id text NOT NULL,
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 140),
 description text NOT NULL CHECK(length(description) BETWEEN 1 AND 4000),
 engagement text NOT NULL CHECK(engagement IN ('employment','contract','volunteer')),
 actor_kind text NOT NULL CHECK(actor_kind IN ('human','ai-service')),
 work_mode text NOT NULL CHECK(work_mode IN ('remote','local','hybrid')),
 location text NOT NULL,
 state text NOT NULL DEFAULT 'draft' CHECK(state='draft'),
 work_authorized boolean NOT NULL DEFAULT false CHECK(NOT work_authorized),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(source,source_id),
 UNIQUE(id,actor_kind),
 CHECK(actor_kind='human' OR engagement='contract')
);
CREATE TABLE neo_careers.workforce_proposals (
 id text PRIMARY KEY,
 opportunity_id text NOT NULL,
 actor_kind text NOT NULL,
 principal_subject text NOT NULL,
 state text NOT NULL DEFAULT 'review-required' CHECK(state='review-required'),
 work_authorized boolean NOT NULL DEFAULT false CHECK(NOT work_authorized),
 spending_authorized boolean NOT NULL DEFAULT false CHECK(NOT spending_authorized),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(opportunity_id,actor_kind) REFERENCES neo_careers.workforce_opportunities(id,actor_kind)
);
ALTER TABLE neo_careers.workforce_opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE neo_careers.workforce_opportunities FORCE ROW LEVEL SECURITY;
ALTER TABLE neo_careers.workforce_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE neo_careers.workforce_proposals FORCE ROW LEVEL SECURITY;
REVOKE ALL ON neo_careers.workforce_opportunities,neo_careers.workforce_proposals FROM PUBLIC;
-- Future tenant policies must derive principal from trusted server authentication,
-- not arbitrary client session settings. Validate owner isolation, role revocation,
-- employer verification and source licensing before granting any service access.
COMMIT;
