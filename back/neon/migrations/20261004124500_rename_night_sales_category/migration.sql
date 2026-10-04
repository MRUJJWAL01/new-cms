-- Rename the Night sales category to Other without losing historical rows.
UPDATE "DailySaleEntry"
SET category = 'Other'
WHERE category = 'Night';
