-- The permissions the moderation API asks for, and the role that has them. Who gets the role is set by hand.
insert into iam.permission (code, name) values
  ('moderation.read', '{"uz":"Şikoyatlarni köriş"}'),
  ('moderation.decide', '{"uz":"Şikoyat va arizani hal qiliş"}');
insert into iam.role (code, name) values ('moderator', '{"uz":"Nazoratçi"}');
insert into iam.role_permission (role_id, permission_id)
  select r.id, p.id from iam.role r, iam.permission p
  where r.code = 'moderator' and p.code in ('moderation.read', 'moderation.decide');
