// Plain-text emails. Every link is built from the configured BASE_URL.
export const confirmAccountMail = ({ username, url }) => ({
  subject: 'Confirm your Camagru account',
  text: `Welcome to The Camagru Pictorial Advertiser, ${username}.\n\nOpen this link within 24 hours to activate your account:\n${url}\n\nIf you did not subscribe, you can ignore this email.\n`,
});

export const alreadyRegisteredMail = ({ url }) => ({
  subject: 'Someone tried to subscribe with your email',
  text: `Someone tried to create a Camagru account with this email address, which already has one.\n\nIf it was you, you can reset your password here:\n${url}\n\nIf not, no action is needed.\n`,
});

export const resetPasswordMail = ({ username, url }) => ({
  subject: 'Reset your Camagru password',
  text: `Hello ${username},\n\nOpen this link within one hour to choose a new password:\n${url}\n\nThe link works once. If you did not ask for this, you can ignore this email.\n`,
});

export const confirmNewEmailMail = ({ username, url }) => ({
  subject: 'Confirm your new Camagru email address',
  text: `Hello ${username},\n\nOpen this link within 24 hours to make this your account email:\n${url}\n\nIf you did not ask for this, ignore this email.\n`,
});

export const emailChangeNoticeMail = ({ username, newEmail }) => ({
  subject: 'Email change requested on your Camagru account',
  text: `Hello ${username},\n\nA change of your account email to ${newEmail} was requested. It only takes effect once that address is confirmed.\n\nIf this was not you, change your password now.\n`,
});

export const passwordChangedMail = ({ username }) => ({
  subject: 'Your Camagru password was changed',
  text: `Hello ${username},\n\nYour password was just changed and all other sessions were signed out. If this was not you, reset your password immediately.\n`,
});

export const newCommentMail = ({ username, commenter, body, url }) => ({
  subject: `${commenter} commented on your photograph`,
  text: `Hello ${username},\n\n${commenter} wrote on your photograph:\n\n${body}\n\nSee it here:\n${url}\n\nYou can switch these emails off on your profile page.\n`,
});
