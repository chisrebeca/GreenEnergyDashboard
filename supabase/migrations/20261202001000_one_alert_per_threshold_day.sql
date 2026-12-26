-- O depășire a unui prag produce cel mult o alertă în fiecare zi.
-- Indexul protejează și procese externe care ar încerca să scrie simultan.
create unique index if not exists alerts_one_per_threshold_per_day
  on public.alerts (threshold_id, consumption_date)
  where threshold_id is not null and consumption_date is not null;
