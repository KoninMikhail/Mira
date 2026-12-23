\set ON_ERROR_STOP on
-- Local operator input; the HTTP export keys cannot write assessments.
UPDATE pilot_event SET assessment = :'assessment'
WHERE kind = 'finding' AND project = :'project'
  AND mr = :'mr'::integer AND key = :'fingerprint'
RETURNING key AS saved_fingerprint
\gset
\echo Saved assessment for :saved_fingerprint
