-- Existing events may remain unclassified until edited.
alter table public.agenda_events
  add column event_type text
  check (event_type is null or length(btrim(event_type)) between 1 and 80);
