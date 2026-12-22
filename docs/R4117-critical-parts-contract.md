# R4117 — Critical parts and inventory matching (draft)
    
## P1 — implemented in this candidate
- Reuse the authenticated, permission-gated equipment inventory search endpoint; active master items only.
- Search by name/code/brand/manufacturer/technical specification/part number/model; Persian and Arabic letters/digits normalized for lookup. Exact warehouse code, then technical number, then name ranked first. Literal matching (not SQL wildcards).
- Live search with debouncing and stale-response protection. Existing structure components query with their technical part number or name. When a component is selected in the spare modal, the matching candidates are fetched; manual editing and explicit item selection remain available. No automatic write, stock entry, or invented inventory.
- User confirms the chosen record and existing save flow; do not silently choose even a single suggestion.
- A successful search with zero matches is distinguished from server errors; direct user to the formal warehouse-item definition route. **No new request workflow is implemented in P1.**

## P2 — blocked pending actual Preview preflight
Execute the already provided `Audit-CMMS-BFG-Critical-Parts.ps1` in the Windows development workstation against Preview 8082. Supply its resulting audit ZIP (manifest, application sources, read-only schema). The Git baseline d941bf006cbb21ea1e17a6cb898f0193fef19628 is not authoritative for the locally patched Preview.

After validating the schema and actual files:
1. Structure tree: critical checkbox for main-/sub-component only; open a dedicated form for the same stable component ID. Prefill existing name, code, brand/model, part number, technical specifications, equipment and parent hierarchy from the source of truth. Do not duplicate identity.
2. Save procurement title and specifications, unit, authorized alternative, supplier reference, purpose (consumable vs backup), quantity needed per equipment, minimum backup quantity, frequency / consumption basis. Validate quantities and units; preserve user-confirmed overrides distinctly. Pending matching must be saveable with no item ID.
3. Link exactly one approved real inventory item ID to each procurement record (allow separate consumables or substitutes as separate records if the confirmed schema supports them). Prevent active duplicate relations and preserve history. Do not silently relink on source changes. A zero-result search permits a formal item-definition request, with workflow state and approval, not direct mutation of stock.
4. Digital dossier and global critical-parts module must project the same records and show warehouse facts from the ledger. No matching item means stock unknown, not zero. Shortage = max(required backup - available, 0), only when stock and backup quantity are both known.
5. Reuse existing permission, equipment/factory scope, row-version, audit, transaction and event-outbox contracts. Do not introduce conflicting sources of truth or migrations before inspecting Preview. Purchase requests require explicit approval.

## Acceptance gates (must pass before apply or merge)
- Existing critical and general spare links still work; no loss or duplication.
- Create from both allowed structure levels; cancel must not commit; save and reload retains state.
- Search partial Persian/English labels, code, technical number, brand, model, zero results, failed API, out-of-order responses and modal replacement; verify SQL against actual PostgreSQL.
- Confirm and reject proposed match; manual search remains usable; no auto-create or stock adjustment.
- Unlinked records remain visible in dossier and global module; unknown stock not displayed as zero.
- Existing permissions, wrong-factory denial, duplicate/concurrent requests and stale version checks.
- Preview baseline file hash checks, backups, full regression suite and authenticated acceptance; deploy only after explicit review.

P1 validation: JavaScript syntax checks and 3 focused Node tests (mock contracts; not live PostgreSQL or browser tests). P2 is not implemented. No modification of running Preview or production database.
