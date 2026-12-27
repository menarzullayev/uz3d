-- The frames a tester's device reached say which kind of device and which build (apps/api/src/faults.ts).
alter table ops.perf_sample add column device text, add column release text;
