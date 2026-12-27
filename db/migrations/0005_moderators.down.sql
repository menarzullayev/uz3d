delete from iam.account_role where role_id in (select id from iam.role where code = 'moderator');
delete from iam.role_permission where role_id in (select id from iam.role where code = 'moderator');
delete from iam.role where code = 'moderator';
delete from iam.permission where code in ('moderation.read', 'moderation.decide');
