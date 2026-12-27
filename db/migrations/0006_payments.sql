-- What payments need (apps/api/src/pay): the provider's own numbers and times of a payment, and who may give money back.
alter table pay.payment add column prepare_no integer;
alter table pay.payment add column provider_time timestamptz;
alter table pay.payment add column cancelled_at timestamptz;
alter table pay.payment add column is_test boolean default false not null;
alter table pay.payment add unique (prepare_no);
comment on column pay.payment.is_test is 'Sinov rejimida ochilgan: haqiqiy pul emas';
comment on column pay.payment.prepare_no is 'Click ga qaytariladigan butun son (merchant_prepare_id)';
comment on column pay.payment.provider_time is 'Provayder tranzaksiyani yaratgan vaqt (Payme)';
-- giving money back asks for the second factor again
insert into iam.permission (code, name, mfa_within) values ('pay.refund', '{"uz":"Pul qaytariş"}', '5 minutes');
insert into iam.role (code, name) values ('cashier', '{"uz":"Kassir"}');
insert into iam.role_permission (role_id, permission_id)
  select r.id, p.id from iam.role r, iam.permission p where r.code = 'cashier' and p.code = 'pay.refund';
