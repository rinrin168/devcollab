// One place for every rule about who may do what. The API asks here and nowhere else.
export const ROLES = ['owner', 'admin', 'lead', 'member', 'guest'];

const ALLOWED = {
  'workspace.rename':  ['owner'],
  'workspace.delete':  ['owner'],
  'members.view':      ['owner', 'admin', 'lead', 'member'],
  'members.manage':    ['owner', 'admin'],
  'project.create':    ['owner', 'admin', 'lead'],
  'project.settings':  ['owner', 'admin'],
  'project.share':     ['owner', 'admin', 'lead'],
  'project.seeAll':    ['owner', 'admin', 'lead'],
  'task.edit':         ['owner', 'admin', 'lead', 'member'],
  'task.deleteAny':    ['owner', 'admin', 'lead'],
  'comment.deleteAny': ['owner', 'admin']
};

export const can = (role, action) => {
  if (!ALLOWED[action]) throw new Error(`Unknown action: ${action}`);
  return ALLOWED[action].includes(role);
};

/** Guests comment only where it has been switched on for them. Everyone else with access may comment. */
export const canComment = (role, access) => role === 'guest' ? !!access?.can_comment : true;
