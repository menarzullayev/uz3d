-- Records of money are never dropped by a rollback.
do $$ begin
  if exists (select from pay.payment) then
    raise exception 'there are payments, restore the backup instead';
  end if;
end $$;
delete from iam.account_role where role_id in (select id from iam.role where code = 'cashier');
delete from iam.role_permission where role_id in (select id from iam.role where code = 'cashier');
delete from iam.role where code = 'cashier';
delete from iam.permission where code = 'pay.refund';
alter table pay.payment drop column prepare_no;
alter table pay.payment drop column provider_time;
alter table pay.payment drop column cancelled_at;
alter table pay.payment drop column is_test;
