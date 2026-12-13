-- R4111: manager-attested runtime and incident coverage; no operational seed.
CREATE TABLE IF NOT EXISTS public.bfg_r4111_reliability_periods (
  id uuid PRIMARY KEY,
  asset_id text NOT NULL REFERENCES public.assets(id),
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  runtime_hours numeric NOT NULL,
  failure_count integer NOT NULL CHECK (failure_count BETWEEN 0 AND 100000),
  event_snapshot jsonb NOT NULL CHECK (jsonb_typeof(event_snapshot)='array'),
  source_ref text NOT NULL CHECK (length(btrim(source_ref)) BETWEEN 1 AND 1000),
  actor text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  voided_by text,
  void_reason text,
  CHECK (period_end>period_start AND period_end-period_start<=interval '366 days'),
  CHECK (runtime_hours>=0 AND runtime_hours<=extract(epoch FROM period_end-period_start)/3600),
  CHECK (runtime_hours>0 OR failure_count=0),
  CHECK (jsonb_array_length(event_snapshot)=failure_count),
  CHECK ((voided_at IS NULL AND voided_by IS NULL AND void_reason IS NULL) OR
         (voided_at IS NOT NULL AND voided_by IS NOT NULL AND length(btrim(void_reason)) BETWEEN 1 AND 1000))
);
CREATE INDEX IF NOT EXISTS bfg_r4111_period_asset_range ON public.bfg_r4111_reliability_periods(asset_id,period_start,period_end) WHERE voided_at IS NULL;
-- Non-overlap enforced by transactional table lock in the service. No direct writes outside service.
