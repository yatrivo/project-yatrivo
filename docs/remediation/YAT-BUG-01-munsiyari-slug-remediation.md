# Production Remediation Procedure: YAT-BUG-01 (Munsiyari Slug Correction)

**Document Version:** 1.0  
**Target Entity:** Destination Record `e108c204-5ee9-466d-92e4-3f7e8fa2660a`  
**Current Value:** `media-e2e-1790249825059`  
**Required Value:** `munsiyari`  
**Author:** Yatrivo Engineering QA  

---

## 1. Summary of Issue

During an earlier automated test execution against the production database, the destination record for **Munsiyari** had its `slug` overwritten by an automated test identifier: `media-e2e-1790249825059`.

As a result:
1. Direct navigation to `/destinations/munsiyari` on the web application returns HTTP 404.
2. The associated trip `Munsiyari Adventure` (id `a1173331-fe9d-40d8-8281-d9f968279c67`) is linked via foreign key in `trip_destinations` to destination ID `e108c204-5ee9-466d-92e4-3f7e8fa2660a`, but searches querying `/api/v1/destinations/munsiyari/trips` return 0 results.

---

## 2. Pre-Execution Safety Verification

Execute the following read-only SQL check to confirm the target record and verify uniqueness:

```sql
-- Step 1: Verify current corrupted record
SELECT id, slug, name, status, created_at, updated_at 
FROM destinations 
WHERE id = 'e108c204-5ee9-466d-92e4-3f7e8fa2660a';

-- Step 2: Confirm 'munsiyari' slug is completely free and unused
SELECT id, slug, name 
FROM destinations 
WHERE slug = 'munsiyari';
-- Expected result: 0 rows returned
```

---

## 3. Remediation Execution

Run the provided migration script [`027_fix_munsiyari_slug.sql`](../../database/migrations/027_fix_munsiyari_slug.sql) or execute the atomic transaction below:

```sql
BEGIN;

UPDATE destinations
SET slug = 'munsiyari',
    updated_at = NOW()
WHERE id = 'e108c204-5ee9-466d-92e4-3f7e8fa2660a'
  AND name = 'Munsiyari';

COMMIT;
```

---

## 4. Post-Execution Cache Invalidation

Because the backend uses Upstash Redis caching for destination endpoints, execute cache key invalidation immediately after the database update:

### Upstash Redis CLI / REST Invalidation:
```bash
# Invalidate specific destination keys
DEL destination:munsiyari
DEL destination:media-e2e-1790249825059
DEL destinations:list:active
DEL destinations:list:all
```

Alternatively, invoke the backend internal cache flush or restart the API service instance to reset in-memory LRU caches.

---

## 5. Post-Remediation Verification Checklist

1. **Verify API Destination Endpoint:**
   ```bash
   curl -I https://api.yatrivo.com/api/v1/destinations/munsiyari
   # Expected: HTTP 200 OK
   ```
2. **Verify Associated Trips:**
   ```bash
   curl -s https://api.yatrivo.com/api/v1/destinations/munsiyari/trips
   # Expected: HTTP 200 OK containing "Munsiyari Adventure"
   ```
3. **Verify Public Frontend Route:**
   - Navigate to `https://yatrivo.com/destinations/munsiyari`.
   - Verify Munsiyari details, Panchachuli peak descriptions, and "Munsiyari Adventure" trip package render correctly.
