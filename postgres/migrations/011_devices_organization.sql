-- Migration 011: Add organization_id to devices table
-- Devices can now be scoped to an organization, enabling h_admin filtering.

ALTER TABLE public.devices
  ADD COLUMN IF NOT EXISTS organization_id bigint NULL;

ALTER TABLE public.devices
  ADD CONSTRAINT IF NOT EXISTS devices_organization_id_fkey
  FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS ix_devices_org ON public.devices USING btree (organization_id);
