-- Admin logins (the user's request, 2026-12-15): team logins that also see the admin-only pages.
ALTER TABLE "User" ADD COLUMN "isAdmin" BOOLEAN NOT NULL DEFAULT false;

-- The team logins when this shipped (only the portal owner's) become its admins.
UPDATE "User" SET "isAdmin" = true WHERE "role" = 'TEAM';
