-- One line per database object; column order is ignored. Equal output means equal schema (used by test_migrate.py).
with mine as (
  select oid, nspname from pg_namespace where nspname !~ '^pg_' and nspname <> 'information_schema'
), ext as (
  select classid, objid from pg_depend where deptype = 'e'
), rel as (
  select c.* from pg_class c join mine n on n.oid = c.relnamespace
  where c.relname not like 'schema\_migration%'
    and not exists (select from ext e where e.classid = 'pg_class'::regclass and e.objid = c.oid)
), dom as (
  select t.* from pg_type t join mine n on n.oid = t.typnamespace
  where t.typtype in ('d', 'e') and not exists (select from ext e where e.classid = 'pg_type'::regclass and e.objid = t.oid)
)
select line from (
  select 'extension ' || extname from pg_extension
  union all select format('schema %s %s', n.nspname, nullif(n.nspacl::text, acldefault('n', n.nspowner)::text)) from mine join pg_namespace n using (oid)
  union all select format('relation %s %s %s %s %s %s %s %s %s', oid::regclass, relkind, pg_get_partkeydef(oid), pg_get_expr(relpartbound, oid),
      nullif(relacl::text, acldefault((case relkind when 'S' then 's' else 'r' end)::"char", relowner)::text),
      relpersistence, relrowsecurity, relforcerowsecurity, reloptions)
    from rel where relkind in ('r', 'p', 'v', 'm', 'S', 'f')
  union all select format('view %s %s', oid::regclass, pg_get_viewdef(oid)) from rel where relkind in ('v', 'm')
  union all select format('column %s.%s %s notnull=%s default=%s %s%s %s', a.attrelid::regclass, a.attname,
      format_type(a.atttypid, a.atttypmod), a.attnotnull, pg_get_expr(d.adbin, d.adrelid), a.attidentity, a.attgenerated, a.attacl)
    from rel r join pg_attribute a on a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped
    left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
    where r.relkind in ('r', 'p', 'v', 'm', 'f')
  union all select format('constraint %s %s %s', coalesce(r.oid::regclass::text, t.oid::regtype::text), c.conname, pg_get_constraintdef(c.oid))
    from pg_constraint c left join rel r on r.oid = c.conrelid left join dom t on t.oid = c.contypid
    where r.oid is not null or t.oid is not null
  union all select pg_get_indexdef(i.indexrelid) || ' valid=' || i.indisvalid from pg_index i join rel r on r.oid = i.indrelid
  union all select pg_get_triggerdef(g.oid) || ' enabled=' || g.tgenabled::text from pg_trigger g join rel r on r.oid = g.tgrelid where not g.tgisinternal
  union all select pg_get_functiondef(p.oid) || coalesce(p.proacl::text, '') from pg_proc p join mine n on n.oid = p.pronamespace
    where p.prokind in ('f', 'p') and not exists (select from ext e where e.classid = 'pg_proc'::regclass and e.objid = p.oid)
  union all select format('policy %s %s %s %s %s %s', p.polrelid::regclass, p.polname, p.polcmd, p.polroles::regrole[],
      pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid)) from pg_policy p join rel r on r.oid = p.polrelid
  union all select format('aggregate %s %s', p.oid::regprocedure, a.aggtransfn) from pg_aggregate a join pg_proc p on p.oid = a.aggfnoid
    join mine n on n.oid = p.pronamespace where not exists (select from ext e where e.classid = 'pg_proc'::regclass and e.objid = p.oid)
  union all select format('type %s %s %s default=%s %s', oid::regtype, typtype, format_type(typbasetype, typtypmod), typdefault,
      (select string_agg(enumlabel, ',' order by enumsortorder) from pg_enum where enumtypid = dom.oid)) from dom
  union all select format('comment %s: %s', pg_describe_object(d.classoid, d.objoid, d.objsubid), d.description)
    from pg_description d where d.objoid >= 16384
      and not exists (select from ext e where e.classid = d.classoid and e.objid = d.objoid)
) x(line) order by line collate "C";
