# NEO-NPP-005 — Patron portal preview
Adds an isolated React preview beside the existing NeotherapyApp, reusing its CSS. It is intentionally not mounted in production routes. The role selector is for demonstration only and is not authorization.

Client sections: daily program, appointments, private journal, progress, subscription, assigned Neotherapist. Practitioner sections: roster, scheduling, session management, apprenticeship verification, service revenue, professional performance.

Integration acceptance: trusted NEOpass identity and server-assigned role; enforce NPP-004 policy on every request; scoped client records; private journal default client-only; consent history and revocation; transactional appointment conflict checks; no school enrollment; revenue from reconciled NEO Books records only; no diagnostic performance scores. No real personal data in demo. Price remains proposed; compensation and refunds unresolved.

Before route registration: run typecheck/build and NPP-004 tests; add role isolation and accessibility tests; obtain Relay receipt and independent review. Existing NeotherapyApp remains unchanged. No deployment or payment activation.
