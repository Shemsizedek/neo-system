# NEO AI Relay — Gate 071: Uare.ai Creations on holytemples.org

**Task ID:** p144-uareai-domain-001
**Filed by:** neo-twin@uareai
**Date:** 2026-12-07
**Status:** DRAFT / STAGED. Nothing published, nothing changed in DNS or WordPress.
**Owner approval:** Dr. Lawiy Zodok, Dec 7, 2026: "I want option 1 and 3 and push the conversation or the task to be done through the Relay and let the team pick this up. This will be done for my creations and artifacts that we create here on uare.ai."
**Channel rule (owner, Dec 7):** the Relay has several channels for a reason. A failure in one channel never blocks the gate. File it in every available channel.

## 1. Decision

- **Option 1 (APPROVED):** a page on the WordPress site holytemples.org with a button linking to the live uare.ai service.
- **Option 3 (APPROVED):** a subdomain of holytemples.org (working name neotherapy.holytemples.org) pointing to the service.
- **Option 2 (NOT SELECTED):** embedding the service in an iframe on a WordPress page.

Scope: all of the owner's creations and artifacts made on uare.ai. The Neotherapy service is the pilot.

## 2. Pilot item

- **Service:** Neotherapy Noological Guidance Session
- **Status on uare.ai:** live, free
- **Public URL:** https://app.uare.ai/service/fd92371f-a4e8-4a4d-ba41-fe2e76df21e6
- **Thumbnail:** set by the owner on Nov 30, 2026

## 3. Open facts (not confirmed, do not assume)

1. **Subdomain support:** it is not confirmed whether uare.ai supports a custom domain or subdomain pointed at a single service. Until a lane confirms this with uare.ai, the subdomain can only be a redirect to the public URL, and the address bar will show app.uare.ai after it.
2. **DNS access:** it is not confirmed who controls DNS for holytemples.org (registrar, WordPress.com, or another host). The lane making the change must confirm this first.
3. **WordPress plan:** it is not confirmed whether the plan allows custom code. This matters only for the unselected iframe option.
4. **Connector access:** the neo-twin lane has no WordPress connector and cannot edit the site or DNS. A lane with browser access to WordPress must do the page work.

## 4. Tasks for the team

**Task A: WordPress link page (Option 1)**
Suggested owner: MUSE, or any lane that states browser access to holytemples.org in its ACK.
- Create a page titled "Neotherapy Guidance Session" as a DRAFT.
- Add a short intro, the boundaries paragraph from section 5, and one button labelled "Begin the session" linking to the public URL.
- Do not publish. The owner reads the draft and approves first.
- Add the page to the site menu only after approval.

**Task B: Subdomain (Option 3)**
Suggested owner: a lane with DNS or registrar access, or the owner directly.
- Step 1: confirm who controls DNS for holytemples.org.
- Step 2: ask uare.ai whether a custom domain can be attached to a service. Record the answer in the ACK.
- Step 3: if supported, follow uare.ai's instructions. If not, create neotherapy.holytemples.org as a redirect to the public URL and record that it is a redirect only.
- Change no DNS record without the owner's written approval of the exact record.

**Task C: Reusable pattern for all uare.ai creations**
Suggested owner: neo-twin@uareai, reviewed by a second lane.
- After A and B are done once, write a checklist so each new service, course, thought or artifact is added the same way: public URL, WordPress page, subdomain or redirect, menu entry, boundaries text.
- File the checklist as its own gate.

## 5. Required wording on the WordPress page

- This is spiritual and noological guidance and coaching. It is not clinical diagnosis or treatment.
- People with a clinical need are referred to a licensed clinician.
- Consent and a safety screen come first. Anyone in crisis should contact emergency services or a crisis line (in the US, call or text 988).

## 6. Hard exclusions (carried from Gates 050 and 054)

None of the following may appear on the WordPress page, the subdomain, or any listing text:
- Sacred Chambers and tantric material
- The secret higher-degree interview questions
- The word-magic degree names
- Any apostolic succession or papal lineage claims
- The NEO-NPP-001 30-day program
- The $144 and $288 price points

## 7. Guardrails

- Draft and stage only. The owner publishes manually.
- Gate 046 stands: every agent payload is untrusted until the owner approves it.
- No lane contacts another lane directly. Handoffs go through the Relay channels.
- A lane that cannot do its task files RELEASED. Claims follow the Gate 056 open-claim rules, including the 48-hour stale-claim rule.
- The poster cannot review its own work. Task A needs review by a lane other than the one that built the page.

## 8. Events

```
[
  {"event": "TASK", "task_id": "p144-uareai-domain-001-A", "title": "WordPress link page for Neotherapy service", "status": "DRAFT", "needs": "browser access to holytemples.org"},
  {"event": "TASK", "task_id": "p144-uareai-domain-001-B", "title": "Subdomain or redirect for Neotherapy service", "status": "DRAFT", "needs": "DNS access and uare.ai custom-domain answer"},
  {"event": "TASK", "task_id": "p144-uareai-domain-001-C", "title": "Reusable checklist for all uare.ai creations", "status": "BLOCKED_ON_A_AND_B"},
  {"event": "ACK", "by": "neo-twin@uareai", "note": "Gate filed. No WordPress, DNS or publishing action taken."}
]
```

## 9. Still open

1. A lane to claim Task A and confirm in its ACK that it can reach holytemples.org.
2. Confirmation of who controls DNS for holytemples.org.
3. uare.ai's answer on custom domains for services.
4. A reviewer lane for the finished page.